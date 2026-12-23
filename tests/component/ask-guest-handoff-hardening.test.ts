import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
const state = vi.hoisted(() => ({
  auth: { currentUser: null as User | null },
  listeners: [] as Array<(u: User | null) => void>,
  snapshots: [] as Array<(v: unknown) => void>,
  call: vi.fn(),
  photos: false,
}));
vi.mock("../../src/shared/firebase", () => ({
  auth: state.auth,
  db: {},
  callService: state.call,
  login: vi.fn(),
}));
vi.mock("../../src/shared/analytics", () => ({ linkAnalyticsOrder: vi.fn() }));
vi.mock("../../src/features/ask/CatalogPurchase", () => ({
  CatalogPurchase: () => null,
}));
vi.mock("../../src/features/ask/InlineSupport", () => ({
  InlineSupport: () => null,
}));
vi.mock("../../src/features/orders/Changes", () => ({
  CustomerChanges: () => null,
}));
vi.mock("../../src/features/ask/InvoiceSummary", () => ({
  InvoiceSummary: () => null,
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_a: unknown, cb: (u: User | null) => void) => {
    state.listeners.push(cb);
    cb(state.auth.currentUser);
    return () => {};
  },
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  limit: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  onSnapshot: (_d: unknown, _o: unknown, cb: (v: unknown) => void) => {
    state.snapshots.push(cb);
    return () => {};
  },
}));
import { useAskCommerce, type Commerce } from "../../src/features/ask/Commerce";
let root: Root, container: HTMLDivElement, c: Commerce;
const guest = {
  market: "US" as const,
  items: [{ name: "Guest headphones", quantity: 2, variant: "" }],
  notes: "guest",
};
const saved = {
  market: "JP" as const,
  items: [{ name: "Existing account item", quantity: 1, variant: "" }],
  notes: "account",
};
function Harness() {
  c = useAskCommerce(
    () => {},
    true,
    () => state.photos,
  );
  return null;
}
async function login(uid: string | null) {
  await act(async () => {
    state.auth.currentUser = uid ? ({ uid } as User) : null;
    state.listeners.forEach((cb) => cb(state.auth.currentUser));
  });
}
async function hydrate(orderId?: string) {
  await act(async () =>
    state.snapshots.at(-1)?.({
      metadata: { fromCache: false },
      data: () => ({
        ownerId: state.auth.currentUser!.uid,
        version: 1,
        updatedAt: 1,
        turns: [],
        draft: saved,
        ...(orderId ? { orderId } : {}),
      }),
    }),
  );
}
beforeEach(async () => {
  state.photos = false;
  state.listeners = [];
  state.snapshots = [];
  state.auth.currentUser = null;
  state.call.mockResolvedValue({ conversationId: null });
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness)));
  await act(async () => c.setDraft(guest));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
it("login captures guest draft without replacing restored account draft; explicit adoption follows authoritative hydration", async () => {
  await login("A");
  expect(c.guestDraftOffer?.draft).toEqual(guest);
  await act(async () => c.adoptGuestDraft());
  expect(c.draft).not.toEqual(guest);
  await hydrate();
  expect(c.draft).toEqual(saved);
  await act(async () => c.adoptGuestDraft());
  expect(c.draft).toEqual(guest);
  expect(c.guestDraftOffer).toBeNull();
  expect(state.call).toHaveBeenCalledTimes(1);
});
it("dismiss preserves existing account draft", async () => {
  await login("A");
  await hydrate();
  await act(async () => c.dismissGuestDraft());
  expect(c.draft).toEqual(saved);
  expect(c.guestDraftOffer).toBeNull();
});
it("switch A to B does not transfer guest or account draft", async () => {
  await login("A");
  await hydrate();
  await login("B");
  expect(c.guestDraftOffer).toBeNull();
  expect(c.draft).toEqual({});
});
it("logout clears offered snapshot", async () => {
  await login("A");
  expect(c.guestDraftOffer).not.toBeNull();
  await login(null);
  expect(c.guestDraftOffer).toBeNull();
  expect(c.draft).toEqual({});
});
it("cancelled login keeps guest draft editable", async () => {
  expect(c.user).toBeNull();
  expect(c.draft).toEqual(guest);
  expect(c.guestDraftOffer).toBeNull();
});
it("stale A snapshot after switching to B cannot hydrate or adopt", async () => {
  await login("A");
  const stale = state.snapshots.at(-1)!;
  await login("B");
  await act(async () =>
    stale({
      metadata: { fromCache: false },
      data: () => ({
        ownerId: "A",
        version: 1,
        updatedAt: 1,
        turns: [],
        draft: guest,
      }),
    }),
  );
  expect(c.draft).toEqual({});
  expect(c.guestDraftOffer).toBeNull();
});

it("descriptive photo-derived guest draft retains mandatory photo reselection even if image state resets after login", async () => {
  state.photos = true;
  await login("A");
  expect(c.guestDraftOffer?.hasPhotos).toBe(true);
  state.photos = false;
  await hydrate();
  await act(async () => c.adoptGuestDraft());
  expect(c.draft.items?.[0].name).toBe("Guest headphones");
  expect(c.draftNeedsPhotoReselection).toBe(true);
});

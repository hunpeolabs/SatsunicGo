import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { usePurchaseEntry } from "../../src/features/ask/usePurchaseEntry";
import { useActionPreview } from "../../src/features/ask/useActionPreview";
import type {
  Commerce,
  CommerceMutation,
} from "../../src/features/ask/Commerce";
const state = vi.hoisted(() => ({
  auth: { currentUser: null as null | { uid: string } },
  listeners: [] as Array<() => void>,
  change: vi.fn(),
  read: vi.fn(),
  navigate: vi.fn(),
  cart: {} as Record<string, unknown>,
}));
vi.mock("../../src/shared/firebase", () => ({ auth: state.auth, db: {} }));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_a: unknown, cb: () => void) => {
    state.listeners.push(cb);
    return () => {};
  },
}));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  getDocFromServer: state.read,
  getDoc: state.read,
}));
vi.mock("../../src/features/cart/cart-store", () => ({
  useCart: () => state.cart,
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => state.navigate }));
let root: Root,
  container: HTMLDivElement,
  entry: (input: CommerceMutation) => Promise<boolean>;
const error = vi.fn();
const product = {
  title: "Test product",
  slug: "test-product",
  status: "published",
  market: "US",
  version: 3,
  orderable: true,
  listedPrice: 25000,
  termsVersion: "v1",
  catalogOptions: ["Blue"],
};
const selection = {
  action: "catalogCheckout",
  payload: {
    productId: "product-a",
    productVersion: 3,
    variant: "Blue",
    quantity: 3,
  },
} as CommerceMutation;
const request = {
  action: "submitRequest",
  payload: {
    market: "US",
    items: [{ name: "Headphones", quantity: 2, variant: "" }],
    notes: "",
  },
} as CommerceMutation;
function Harness({ photos = false }: { photos?: boolean }) {
  entry = usePurchaseEntry(error, "en", () => photos);
  return null;
}
async function render(photos = false) {
  await act(async () => root.render(createElement(Harness, { photos })));
}
beforeEach(() => {
  vi.clearAllMocks();
  state.listeners = [];
  state.auth.currentUser = null;
  state.cart = {
    user: null,
    busy: false,
    pending: null,
    loading: false,
    change: state.change,
  };
  state.change.mockResolvedValue(true);
  state.read.mockResolvedValue({ data: () => product });
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
it("guest adds exact quantity and variant then navigates only after acknowledged merge", async () => {
  await render();
  expect(await entry(selection)).toBe(true);
  expect(state.change).toHaveBeenCalledWith({
    action: "merge",
    items: [
      expect.objectContaining({
        productId: "product-a",
        quantity: 3,
        variant: "Blue",
      }),
    ],
  });
  expect(state.navigate).toHaveBeenCalledWith("/cart");
});
it.each([
  { version: 4 },
  { orderable: false },
  { catalogOptions: ["Red"] },
  { listedPrice: 1e12 },
])(
  "rejects stale/unavailable/invalid total before merge %j",
  async (override) => {
    state.read.mockResolvedValue({ data: () => ({ ...product, ...override }) });
    await render();
    expect(await entry(selection)).toBe(false);
    expect(state.change).not.toHaveBeenCalled();
    expect(state.navigate).not.toHaveBeenCalled();
  },
);
it("unknown merge acknowledgement never navigates or retries", async () => {
  state.change.mockResolvedValue(false);
  await render();
  expect(await entry(selection)).toBe(false);
  expect(state.change).toHaveBeenCalledTimes(1);
  expect(state.navigate).not.toHaveBeenCalled();
});
it("account change during fresh read cannot mutate old or new cart", async () => {
  let resolve!: (value: unknown) => void;
  state.read.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await render();
  const pending = entry(selection);
  state.auth.currentUser = { uid: "B" };
  state.cart.user = { uid: "B" };
  state.listeners.forEach((cb) => cb());
  resolve({ data: () => product });
  expect(await pending).toBe(false);
  expect(state.change).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
});
it("same owner returning after a different account still invalidates in-flight request", async () => {
  let resolve!: (value: unknown) => void;
  state.read.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await render();
  const pending = entry(selection);
  state.auth.currentUser = { uid: "B" };
  state.listeners.forEach((cb) => cb());
  state.auth.currentUser = null;
  state.listeners.forEach((cb) => cb());
  resolve({ data: () => product });
  expect(await pending).toBe(false);
  expect(state.change).not.toHaveBeenCalled();
});
it("handoff keeps existing editor in separate slot", async () => {
  sessionStorage.setItem("request-draft:anonymous", "existing");
  await render();
  expect(await entry(request)).toBe(true);
  expect(sessionStorage.getItem("request-draft:anonymous")).toBe("existing");
  expect(
    JSON.parse(sessionStorage.getItem("request-draft-handoff:anonymous")!),
  ).toMatchObject({ market: "US" });
  expect(state.change).not.toHaveBeenCalled();
  expect(state.navigate).toHaveBeenCalledWith("/request?from=ask");
});
it("photo-based request is retained in Ask rather than silently losing images", async () => {
  await render(true);
  expect(await entry(request)).toBe(false);
  expect(state.navigate).not.toHaveBeenCalled();
  expect(error).toHaveBeenLastCalledWith(
    expect.stringContaining("reselect your photos"),
  );
});
it("busy cart blocks duplicate action", async () => {
  state.cart.busy = true;
  await render();
  expect(await entry(selection)).toBe(false);
  expect(state.read).not.toHaveBeenCalled();
});
it("rapid confirmation only merges once", async () => {
  let resolve!: (value: unknown) => void;
  state.change.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await render();
  const first = entry(selection);
  await Promise.resolve();
  await Promise.resolve();
  expect(await entry(selection)).toBe(false);
  resolve(true);
  expect(await first).toBe(true);
  expect(state.change).toHaveBeenCalledTimes(1);
});
it("canonical interception never calls legacy order workflow, including failed handoff", async () => {
  const legacy = vi.fn(),
    purchase = vi.fn().mockResolvedValue(false);
  let actions!: ReturnType<typeof useActionPreview>;
  const commerce = {
    busy: false,
    pendingOperation: null,
    commandScope: () => null,
    commandIdentity: () => null,
    readinessIssue: () => null,
    run: legacy,
  } as unknown as Commerce;
  function Preview() {
    actions = useActionPreview({
      commerce,
      history: false,
      accountPending: false,
      onReview: vi.fn(),
      purchaseEntry: purchase,
    });
    return null;
  }
  await act(async () => root.render(createElement(Preview)));
  expect(await actions.request(request, true)).toBe("blocked");
  expect(purchase).toHaveBeenCalledOnce();
  expect(legacy).not.toHaveBeenCalled();
});
it.each(["history", "accountPending", "pending", "dirty"])(
  "canonical handoff respects %s fence",
  async (fence) => {
    const purchase = vi.fn(),
      legacy = vi.fn();
    let actions!: ReturnType<typeof useActionPreview>;
    const commerce = {
      busy: false,
      pendingOperation: fence === "pending" ? "operation" : null,
      commandScope: () => null,
      readinessIssue: () => (fence === "dirty" ? "manual-unsaved" : null),
      run: legacy,
    } as unknown as Commerce;
    function Preview() {
      actions = useActionPreview({
        commerce,
        history: fence === "history",
        accountPending: fence === "accountPending",
        onReview: vi.fn(),
        purchaseEntry: purchase,
      });
      return null;
    }
    await act(async () => root.render(createElement(Preview)));
    expect(await actions.request(request)).toBe("blocked");
    expect(purchase).not.toHaveBeenCalled();
    expect(legacy).not.toHaveBeenCalled();
  },
);
it("revoked conversation/history admission during product read prevents merge", async () => {
  let resolve!: (value: unknown) => void;
  state.read.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  let allowed = true;
  let guarded!: (
    input: CommerceMutation,
    admit: () => boolean,
  ) => Promise<boolean>;
  function Guarded() {
    guarded = usePurchaseEntry(error, "en");
    return null;
  }
  await act(async () => root.render(createElement(Guarded)));
  const pending = guarded(selection, () => allowed);
  allowed = false;
  resolve({ data: () => product });
  expect(await pending).toBe(false);
  expect(state.change).not.toHaveBeenCalled();
});
it("storage denial keeps Ask open and reports failure", async () => {
  await render();
  const spy = vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
    throw Error("denied");
  });
  try {
    expect(await entry(request)).toBe(false);
    expect(state.navigate).not.toHaveBeenCalled();
    expect(error).toHaveBeenLastCalledWith(
      expect.stringContaining("could not be transferred"),
    );
  } finally {
    spy.mockRestore();
  }
});

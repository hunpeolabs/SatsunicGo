import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import type { User } from "firebase/auth";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  call: vi.fn(),
  server: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("../../src/shared/firebase", () => ({
  configured: true,
  db: {},
  callService: state.call,
}));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ collection, id }),
  getDoc: vi.fn(),
  getDocFromServer: state.server,
}));
vi.mock("../../src/features/cart/cart-store", () => ({
  useCart: () => ({ cart: { revision: 1 }, refresh: state.refresh }),
}));
vi.mock("../../src/shared/feedback", () => ({ notify: vi.fn() }));
import { RequestForm } from "../../src/features/requests/RequestForm";
let root: Root, host: HTMLDivElement;
const owner = (uid: string) => ({ uid }) as User;
const editable = (name: string) => ({
  version: 2,
  market: "US",
  items: [{ content: name, quantity: 1, variant: "", researchedPrice: "1.00" }],
  notes: "",
  preferredStore: "",
  budget: "",
  desiredBy: "",
  images: [],
});
const render = (user: User | null) =>
  act(async () => {
    root.render(
      <MemoryRouter>
        <RequestForm user={user} signIn={async () => {}} />
      </MemoryRouter>,
    );
  });
const button = (label: string) =>
  Array.from(host.querySelectorAll("button")).find((el) =>
    el.textContent?.includes(label),
  )!;
const fakeFile = (bytes: Promise<ArrayBuffer>) =>
  ({
    size: 3,
    type: "image/png",
    name: "guest.png",
    arrayBuffer: () => bytes,
  }) as File;
const chooseFile = async (file: File) =>
  act(async () => {
    const picker = host.querySelector('input[type="file"]')!;
    Object.defineProperty(picker, "files", {
      configurable: true,
      value: [file],
    });
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });
const settleReading = () =>
  vi.waitFor(
    async () => {
      await act(async () => {});
      expect(host.textContent).not.toContain("Đang đọc ảnh…");
    },
    { timeout: 3000, interval: 20 },
  );
const imageId = "3805f3b9-53fd-4896-a921-6928db92cdf4",
  operationId = "99999999-9999-4999-8999-999999999999",
  draftId = "11111111-1111-4111-8111-111111111111";
const pending = (known = true) => ({
  cartRevision: 1,
  operationId,
  payload: JSON.stringify({
    market: "US",
    items: [{ name: "Tai nghe", quantity: 1, unitSourceMinor: 100 }],
    notes: "",
  }),
  ...(known ? { orderId: draftId } : {}),
  images: [
    {
      hash: "a".repeat(64),
      operationId: imageId,
      itemIndex: 0,
      uploaded: false,
    },
  ],
});
beforeEach(() => {
  sessionStorage.clear();
  state.call.mockReset();
  state.server.mockReset();
  state.refresh.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,AQID";
      onload: (() => void) | null = null;
      readAsDataURL() {
        this.onload?.();
      }
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
it("restores first completed item with an incomplete second row through actual form remount", async () => {
  const draft = {
    ...editable("Tai nghe"),
    items: [
      ...editable("Tai nghe").items,
      { content: "https://", quantity: 0, variant: "", researchedPrice: "-" },
    ],
  };
  sessionStorage.setItem("request-draft:anonymous", JSON.stringify(draft));
  await render(null);
  expect(
    Array.from(host.querySelectorAll("textarea"))
      .slice(0, 2)
      .map((el) => el.value),
  ).toEqual(["Tai nghe", "https://"]);
  await act(async () => root.unmount());
  root = createRoot(host);
  await render(null);
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "Tai nghe",
  );
  expect(
    (host.querySelector("#request-price-1") as HTMLInputElement).value,
  ).toBe("-");
});
it("links missing price to the field and focuses it before leaving item step", async () => {
  const draft = editable("Tai nghe");
  draft.items[0].researchedPrice = "";
  sessionStorage.setItem("request-draft:anonymous", JSON.stringify(draft));
  await render(null);
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const price = host.querySelector<HTMLInputElement>("#request-price-0")!;
  expect(price.getAttribute("aria-invalid")).toBe("true");
  expect(price.getAttribute("aria-describedby")).toBe("request-price-error-0");
  expect(document.activeElement).toBe(price);
  expect(host.textContent).toContain("Nhập giá bạn đã tìm hiểu cho món này.");
});
it("prevents saved-account draft choice while actual composer file reading is in progress", async () => {
  sessionStorage.setItem(
    "request-draft:anonymous",
    JSON.stringify(editable("Guest draft")),
  );
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify(editable("Account draft")),
  );
  await render(null);
  await render(owner("A"));
  let finish!: (value: ArrayBuffer) => void;
  const bytes = new Promise<ArrayBuffer>((resolve) => {
    finish = resolve;
  });
  await chooseFile(fakeFile(bytes));
  const saved = button("Dùng bản nháp đã lưu");
  expect(saved.disabled).toBe(true);
  await act(async () => saved.click());
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "Guest draft",
  );
  await act(async () => {
    finish(new Uint8Array([1, 2, 3]).buffer);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await settleReading();
  expect(saved.disabled).toBe(false);
  await act(async () => saved.click());
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "Account draft",
  );
  expect(host.querySelectorAll(".composerImages img")).toHaveLength(0);
});
it("discards a late guest file read after mounted login and a late private read after account switch", async () => {
  sessionStorage.setItem(
    "request-draft:anonymous",
    JSON.stringify(editable("Guest draft")),
  );
  sessionStorage.setItem(
    "request-draft:B",
    JSON.stringify(editable("B draft")),
  );
  await render(null);
  let finish!: (value: ArrayBuffer) => void;
  await chooseFile(
    fakeFile(
      new Promise((resolve) => {
        finish = resolve;
      }),
    ),
  );
  await render(owner("A"));
  await act(async () => {
    finish(new Uint8Array([1, 2, 3]).buffer);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(host.querySelectorAll(".composerImages img")).toHaveLength(0);
  let finishPrivate!: (value: ArrayBuffer) => void;
  await chooseFile(
    fakeFile(
      new Promise((resolve) => {
        finishPrivate = resolve;
      }),
    ),
  );
  await render(owner("B"));
  await act(async () => {
    finishPrivate(new Uint8Array([1, 2, 3]).buffer);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "B draft",
  );
  expect(host.querySelectorAll(".composerImages img")).toHaveLength(0);
  expect(sessionStorage.getItem("request-draft:B")).not.toContain(
    "Guest draft",
  );
});
it("copies known removed draft locally only after a fresh owner cart proves no hold and no original line", async () => {
  sessionStorage.setItem("request-cart-pending:A", JSON.stringify(pending()));
  state.server.mockResolvedValue({
    exists: () => true,
    metadata: { fromCache: false },
    data: () => ({ ownerId: "A", revision: 3, updatedAt: 1, items: [] }),
  });
  await render(owner("A"));
  await act(async () => button("Tạo bản nháp mới").click());
  expect(state.server).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem("request-cart-pending:A")).toBeNull();
  expect(host.textContent).toContain(
    "Đã khôi phục nội dung thành bản nháp mới",
  );
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "Tai nghe",
  );
  expect(state.call).not.toHaveBeenCalled();
});
it.each([
  { ownerId: "B" },
  { ownerId: "A", activeCheckoutId: operationId },
  { ownerId: "A", cached: true },
])(
  "retains known attempt if fresh cart is wrong-owner, held or cached: %j",
  async (data) => {
    sessionStorage.setItem("request-cart-pending:A", JSON.stringify(pending()));
    state.server.mockResolvedValue({
      exists: () => true,
      metadata: { fromCache: Boolean(data.cached) },
      data: () => ({ revision: 3, updatedAt: 1, items: [], ...data }),
    });
    await render(owner("A"));
    await act(async () => button("Tạo bản nháp mới").click());
    expect(sessionStorage.getItem("request-cart-pending:A")).not.toBeNull();
    expect(state.call).not.toHaveBeenCalled();
  },
);
it("never offers local copy for unknown add result without acknowledged draft id", async () => {
  sessionStorage.setItem(
    "request-cart-pending:A",
    JSON.stringify(pending(false)),
  );
  await render(owner("A"));
  expect(button("Tạo bản nháp mới")).toBeUndefined();
  expect(sessionStorage.getItem("request-cart-pending:A")).not.toBeNull();
});

it("rejects wrong recovery bytes then uploads exact original bytes with original item/UUID, without another add", async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  const snapshot = pending();
  snapshot.images[0].hash = hash;
  sessionStorage.setItem("request-cart-pending:A", JSON.stringify(snapshot));
  state.call.mockResolvedValue({});
  await render(owner("A"));
  const recoveryPicker = () =>
    Array.from(
      host.querySelectorAll<HTMLInputElement>('input[type="file"]'),
    ).at(-1)!;
  const recover = async (values: number[]) =>
    act(async () => {
      const picker = recoveryPicker();
      Object.defineProperty(picker, "files", {
        configurable: true,
        value: [fakeFile(Promise.resolve(new Uint8Array(values).buffer))],
      });
      picker.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  await recover([4, 5, 6]);
  await settleReading();
  expect(host.textContent).toContain("Ảnh vừa chọn khác ảnh gốc");
  expect(state.call).not.toHaveBeenCalled();
  await recover([1, 2, 3]);
  await settleReading();
  expect(host.textContent).toContain("Ảnh gốc đã sẵn sàng");
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(state.call).toHaveBeenCalledExactlyOnceWith("purchaseDraftImage", {
    action: "upload",
    draftId,
    itemIndex: 0,
    operationId: imageId,
    mime: "image/png",
    base64: "AQID",
  });
  expect(sessionStorage.getItem("request-cart-pending:A")).toBeNull();
});
it("does not apply a delayed absent-cart copy after switching account", async () => {
  sessionStorage.setItem("request-cart-pending:A", JSON.stringify(pending()));
  sessionStorage.setItem(
    "request-draft:B",
    JSON.stringify(editable("B draft")),
  );
  let finish!: (value: unknown) => void;
  state.server.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await render(owner("A"));
  await act(async () => button("Tạo bản nháp mới").click());
  await render(owner("B"));
  await act(async () =>
    finish({
      exists: () => true,
      metadata: { fromCache: false },
      data: () => ({ ownerId: "A", revision: 3, updatedAt: 1, items: [] }),
    }),
  );
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "B draft",
  );
  expect(sessionStorage.getItem("request-cart-pending:A")).not.toBeNull();
});
it("clears private form before displaying a different account even when storage reads fail", async () => {
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify(editable("Private A draft")),
  );
  await render(owner("A"));
  const read = vi.spyOn(sessionStorage, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  await render(owner("B"));
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
  expect(host.textContent).not.toContain("Private A draft");
  expect(host.textContent).toContain("Chưa đọc được lần gửi trước");
  read.mockRestore();
});

it("shows stale pricing recovery once and preserves the actual reviewed request after a rejected add", async () => {
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify(editable("QA stale pricing request")),
  );
  state.call.mockRejectedValue(
    Object.assign(
      new Error("Giá mua hộ đang chờ cập nhật. Nội dung của bạn được giữ lại."),
      { code: "functions/failed-precondition" },
    ),
  );
  await render(owner("A"));
  const submit = () =>
    act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
  await submit();
  await submit();
  await submit();
  expect(state.call).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain(
    "Chưa thêm được món vào giỏ. Giá mua hộ đang chờ cập nhật. Nội dung của bạn được giữ lại.",
  );
  expect(host.textContent?.match(/Nội dung của bạn/g)).toHaveLength(1);
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "QA stale pricing request",
  );
  expect(sessionStorage.getItem("request-draft:A")).toContain(
    "QA stale pricing request",
  );
  expect(sessionStorage.getItem("request-cart-pending:A")).toBeNull();
  expect(host.textContent).not.toContain("Đã thêm món cần tìm mua vào giỏ");
});

it("offers prominent cart continuation only after add and every photo upload acknowledge; another request is deliberate", async () => {
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify({
      ...editable("Tai nghe và ảnh"),
      notes: "Ghi chú yêu cầu trước",
    }),
  );
  let finishUpload!: (value: unknown) => void;
  state.call.mockImplementation((name: string) =>
    name === "purchaseCheckout"
      ? Promise.resolve({ id: draftId })
      : new Promise((resolve) => {
          finishUpload = resolve;
        }),
  );
  await render(owner("A"));
  await chooseFile(fakeFile(Promise.resolve(new Uint8Array([1, 2, 3]).buffer)));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await settleReading();
  await chooseFile(fakeFile(Promise.resolve(new Uint8Array([4, 5, 6]).buffer)));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await settleReading();
  const submit = () =>
    act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
  await submit();
  await submit();
  await submit();
  expect(state.call.mock.calls.map((call) => call[0])).toEqual([
    "purchaseCheckout",
    "purchaseDraftImage",
  ]);
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  expect(host.querySelector("form")).not.toBeNull();
  await act(async () => finishUpload({}));
  expect(state.call.mock.calls.map((call) => call[0])).toEqual([
    "purchaseCheckout",
    "purchaseDraftImage",
    "purchaseDraftImage",
  ]);
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  await act(async () => finishUpload({}));
  const continuation = host.querySelector<HTMLAnchorElement>(
    ".requestSuccessCart",
  )!;
  expect(continuation.getAttribute("href")).toBe("/cart");
  expect(continuation.textContent).toBe("Xem giỏ hàng →");
  expect(host.querySelector("form")).toBeNull();
  expect(host.querySelector(".requestStepper")).toBeNull();
  expect(document.activeElement?.id).toBe("request-success-heading");
  expect(sessionStorage.getItem("request-cart-pending:A")).toBeNull();
  expect(sessionStorage.getItem("request-draft:A")).toBeNull();
  await act(async () => button("Thêm yêu cầu khác").click());
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
  expect(host.textContent).not.toContain("Ghi chú yêu cầu trước");
  expect(state.call).toHaveBeenCalledTimes(3);
  expect(JSON.parse(sessionStorage.getItem("request-draft:A")!).notes).toBe("");
});
it("keeps upload recovery and hides completed-cart CTA when add acknowledges but photo upload fails", async () => {
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify(editable("Tai nghe upload fail")),
  );
  state.call.mockImplementation((name: string) =>
    name === "purchaseCheckout"
      ? Promise.resolve({ id: draftId })
      : Promise.reject(Error("Ảnh chưa tải được")),
  );
  await render(owner("A"));
  await chooseFile(fakeFile(Promise.resolve(new Uint8Array([1, 2, 3]).buffer)));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await settleReading();
  for (let step = 0; step < 3; step++)
    await act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  expect(host.textContent).toContain("ảnh chưa tải đủ");
  expect(
    JSON.parse(sessionStorage.getItem("request-cart-pending:A")!).orderId,
  ).toBe(draftId);
});

it("does not show completed-cart CTA from an old account's delayed add response", async () => {
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify(editable("A request")),
  );
  sessionStorage.setItem(
    "request-draft:B",
    JSON.stringify(editable("B draft")),
  );
  let finish!: (value: unknown) => void;
  state.call.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await render(owner("A"));
  for (let step = 0; step < 3; step++)
    await act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
  await render(owner("B"));
  await act(async () => finish({ id: draftId }));
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "B draft",
  );
  expect(sessionStorage.getItem("request-cart-pending:A")).not.toBeNull();
});
it("does not show completed-cart CTA from an old account's delayed post-upload cart refresh", async () => {
  const completed = pending();
  completed.images[0].uploaded = true;
  sessionStorage.setItem("request-cart-pending:A", JSON.stringify(completed));
  sessionStorage.setItem(
    "request-draft:B",
    JSON.stringify(editable("B draft")),
  );
  let finish!: () => void;
  state.refresh.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  await render(owner("A"));
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(state.refresh).toHaveBeenCalledTimes(1);
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  await render(owner("B"));
  await act(async () => finish());
  expect(host.querySelector(".requestSuccessCart")).toBeNull();
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "B draft",
  );
});

it("keeps completed request removed on reload and does not offer an empty private draft on mounted login", async () => {
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify({
      ...editable("Completed request"),
      notes: "Old private notes",
      budget: "1000",
    }),
  );
  state.call.mockResolvedValue({ id: draftId });
  await render(owner("A"));
  for (let step = 0; step < 3; step++)
    await act(async () => {
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
  expect(host.querySelector(".requestSuccessCart")).not.toBeNull();
  expect(sessionStorage.getItem("request-draft:A")).toBeNull();
  await act(async () => root.unmount());
  root = createRoot(host);
  await render(owner("A"));
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
  expect(host.textContent).not.toContain("Old private notes");
  await act(async () => root.unmount());
  root = createRoot(host);
  sessionStorage.setItem(
    "request-draft:anonymous",
    JSON.stringify(editable("New guest request")),
  );
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify({
      ...editable(""),
      items: [{ content: "", quantity: 1, variant: "", researchedPrice: "" }],
    }),
  );
  await render(null);
  await render(owner("A"));
  expect(host.textContent).not.toContain("Tài khoản này có bản nháp đã lưu");
  expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
    "New guest request",
  );
});
it("still offers existing partial-only private input when guest logs in", async () => {
  sessionStorage.setItem(
    "request-draft:anonymous",
    JSON.stringify(editable("Guest request")),
  );
  sessionStorage.setItem(
    "request-draft:A",
    JSON.stringify({
      ...editable(""),
      items: [
        { content: "https://", quantity: 1, variant: "", researchedPrice: "" },
      ],
    }),
  );
  await render(null);
  await render(owner("A"));
  expect(host.textContent).toContain("Tài khoản này có bản nháp đã lưu");
});

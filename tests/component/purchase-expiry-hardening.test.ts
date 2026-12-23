import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { User } from "firebase/auth";
import type { PurchaseCheckout } from "../../packages/domain/purchase-checkout";

const state = vi.hoisted(() => ({ call: vi.fn(), refresh: vi.fn() }));
vi.mock("../../src/shared/firebase", () => ({ callService: state.call }));
vi.mock("../../src/features/cart/cart-store", () => ({
  useCart: () => ({ refresh: state.refresh }),
}));
vi.mock("../../src/features/cart/purchase-checkout", () => ({
  PurchaseJourney: () => null,
}));
vi.mock("../../src/features/cart/purchase-completion", () => ({
  PurchaseCompletion: () => createElement("p", null, "Đã ghi nhận thanh toán"),
}));
import { PurchasePayment } from "../../src/features/cart/purchase-payment";

const fixture = (overrides: Partial<PurchaseCheckout> = {}) =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    ownerId: "expiry-owner",
    provider: "sepay_sandbox",
    state: "pending",
    total: 125000,
    expiresAt: Date.now() - 1,
    sepayInvoice: "SSG-SBX-00000000000040008000000000000001",
    lines: [],
    ...overrides,
  }) as PurchaseCheckout;
let container: HTMLDivElement;
let root: Root;
async function render() {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        {
          initialEntries: [
            "/checkout/payment/00000000-0000-4000-8000-000000000001",
          ],
        },
        createElement(
          Routes,
          null,
          createElement(Route, {
            path: "/checkout/payment/:id",
            element: createElement(PurchasePayment, {
              user: { uid: "expiry-owner" } as User,
              signIn: vi.fn(),
            }),
          }),
        ),
      ),
    );
  });
}
const buttons = () => [...container.querySelectorAll("button")];
const checkButton = () =>
  buttons().find((b) => b.textContent === "Kiểm tra lại trạng thái")!;
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
}
beforeEach(() => {
  vi.useRealTimers();
  state.call.mockReset();
  state.refresh.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it.each(["pending", "unknown"] as const)(
  "expired %s keeps reference and offers status/support without reopening gateway",
  async (paymentState) => {
    state.call.mockImplementation(async (name: string) =>
      name === "purchaseCheckout" ? fixture({ state: paymentState }) : {},
    );
    await render();
    expect(container.textContent).toContain("Lượt thanh toán cần kiểm tra");
    expect(container.textContent).toContain(fixture().id);
    expect(container.querySelector('a[href="/support"]')?.textContent).toBe(
      "Liên hệ hỗ trợ thanh toán",
    );
    expect(buttons().some((b) => b.textContent === "Tiếp tục thanh toán")).toBe(
      false,
    );
    await click(checkButton());
    expect(
      state.call.mock.calls.filter(([, body]) => body.action === "reconcile"),
    ).toHaveLength(2);
    expect(
      state.call.mock.calls.every(([, body]) =>
        ["status", "reconcile"].includes(body.action),
      ),
    ).toBe(true);
    expect(state.refresh).not.toHaveBeenCalled();
  },
);
it("preserves support recovery when provider readback fails", async () => {
  state.call.mockImplementation(async (name: string) => {
    if (name === "purchaseCheckout") return fixture();
    throw Error("provider unavailable");
  });
  await render();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Chưa kiểm tra được",
  );
  expect(container.querySelector('a[href="/support"]')).not.toBeNull();
  expect(checkButton().disabled).toBe(false);
  expect(state.refresh).not.toHaveBeenCalled();
});
it("does not need provider order/invoice proof to show safe expiry support", async () => {
  state.call.mockResolvedValue(fixture({ sepayInvoice: undefined }));
  await render();
  expect(container.querySelector('a[href="/support"]')).not.toBeNull();
  expect(state.call).toHaveBeenCalledTimes(1);
  expect(state.refresh).not.toHaveBeenCalled();
});
it("late paid readback supersedes expiry recovery", async () => {
  let reads = 0;
  state.call.mockImplementation(async (name: string) =>
    name === "purchaseCheckout"
      ? fixture({ state: ++reads === 1 ? "pending" : "paid" })
      : {},
  );
  await render();
  expect(container.textContent).toContain("Đã ghi nhận thanh toán");
  expect(container.textContent).not.toContain("Lượt thanh toán cần kiểm tra");
  expect(state.refresh).toHaveBeenCalledTimes(1);
});
it("expired cancelled replay stays cancelled and does not reconcile again", async () => {
  state.call.mockResolvedValue(fixture({ state: "cancelled" }));
  await render();
  expect(container.textContent).toContain("Lượt thanh toán đã hủy");
  expect(container.textContent).not.toContain("Lượt thanh toán cần kiểm tra");
  expect(state.call).toHaveBeenCalledTimes(1);
});
it("switches an open page to recovery when the deadline passes", async () => {
  vi.useFakeTimers();
  state.call.mockResolvedValue(
    fixture({ sepayInvoice: undefined, expiresAt: Date.now() + 1000 }),
  );
  await render();
  expect(buttons().some((b) => b.textContent === "Tiếp tục thanh toán")).toBe(
    true,
  );
  await act(async () => {
    vi.advanceTimersByTime(1001);
  });
  expect(container.textContent).toContain("Lượt thanh toán cần kiểm tra");
  expect(buttons().some((b) => b.textContent === "Tiếp tục thanh toán")).toBe(
    false,
  );
});
it("guards expiry during a delayed form response without submitting it", async () => {
  vi.useFakeTimers();
  const deadline = Date.now() + 1000;
  let resolveForm!: (value: unknown) => void;
  state.call.mockImplementation(
    async (_name: string, body: { action: string }) => {
      if (body.action === "createCheckout")
        return new Promise((resolve) => {
          resolveForm = resolve;
        });
      return fixture({ sepayInvoice: undefined, expiresAt: deadline });
    },
  );
  await render();
  await click(buttons().find((b) => b.textContent === "Tiếp tục thanh toán")!);
  await act(async () => {
    vi.advanceTimersByTime(1001);
    resolveForm({ invalid: "would fail admission if submitted" });
  });
  expect(container.textContent).toContain("Lượt thanh toán cần kiểm tra");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector('form[action*="sepay"]')).toBeNull();
});
it("late payment routed to review retains the no-repeat warning", async () => {
  let reads = 0;
  state.call.mockImplementation(async (name: string) =>
    name === "purchaseCheckout"
      ? fixture({
          state: ++reads === 1 ? "pending" : "review_required",
          receivedAmount: 125000,
        })
      : {},
  );
  await render();
  expect(container.textContent).toContain("Khoản tiền cần đối chiếu");
  expect(container.textContent).toContain("không thanh toán lại");
  expect(container.textContent).not.toContain("Lượt thanh toán cần kiểm tra");
  expect(state.refresh).not.toHaveBeenCalled();
});
it("repeated status activation shares one in-flight check", async () => {
  state.call.mockResolvedValue(fixture({ sepayInvoice: undefined }));
  await render();
  let resolveRead!: (value: unknown) => void;
  state.call.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      }),
  );
  const button = checkButton();
  await act(async () => {
    button.click();
    button.click();
  });
  expect(state.call).toHaveBeenCalledTimes(2);
  expect(button.disabled).toBe(true);
  await act(async () => {
    resolveRead(fixture({ sepayInvoice: undefined }));
  });
  expect(button.disabled).toBe(false);
});

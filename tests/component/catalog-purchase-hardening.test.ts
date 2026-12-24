import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ContentRow } from "../../src/shared/public-content";
const state = vi.hoisted(() => ({
  change: vi.fn(),
  docs: vi.fn(),
  consume: vi.fn(),
}));
vi.mock("../../src/features/cart/cart-store", () => ({
  useCart: () => ({
    change: state.change,
    consume: state.consume,
    busy: false,
    pending: false,
    loading: false,
    user: null,
    cached: false,
    online: true,
  }),
}));
vi.mock("../../src/shared/firebase", () => ({
  db: {},
  callService: vi.fn(),
  emulatorMode: false,
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  getDocs: state.docs,
}));
import { ProductCheckout } from "../../src/features/products/Checkout";
import { AddToCart } from "../../src/features/cart/AddToCart";
const product = {
  body: "",
  id: "headphones",
  title: "Tai nghe có ảnh",
  slug: "headphones",
  status: "published",
  market: "US",
  version: 2,
  orderable: true,
  listedPrice: 1650000,
  termsVersion: "v1",
  catalogOptions: [],
} as ContentRow;
let host: HTMLDivElement, root: Root;
function Location() {
  return createElement(
    "output",
    { "data-location": true },
    useLocation().pathname,
  );
}
async function renderCheckout(mediaId?: string) {
  state.docs.mockResolvedValue({
    empty: false,
    docs: [
      {
        id: product.id,
        data: () => ({
          ...product,
          ...(mediaId ? { mediaId, mediaAlt: "Tai nghe màu đen" } : {}),
        }),
      },
    ],
  });
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/products/headphones/checkout?quantity=3"] },
        createElement(
          Routes,
          null,
          createElement(Route, {
            path: "/products/:slug/checkout",
            element: createElement(ProductCheckout, {
              user: null,
              signIn: vi.fn(),
            }),
          }),
        ),
      ),
    );
  });
}
async function renderAdd(input = product) {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/products/headphones"] },
        createElement(AddToCart, { product: input }),
        createElement(Location),
      ),
    );
  });
}
function buyButton() {
  return [...host.querySelectorAll("button")].find(
    (b) => b.textContent === "Yêu cầu mua hộ",
  )!;
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("real ProductCheckout DOM image and pricing", () => {
  it("renders a safely encoded real media URL, descriptive alt and stable dimensions", async () => {
    await renderCheckout("photo/with?query");
    const img = host.querySelector(".catalogPurchaseImage img")!;
    expect(img.getAttribute("src")).toBe("/media/photo%2Fwith%3Fquery");
    expect(img.getAttribute("alt")).toBe("Tai nghe màu đen");
    expect(img.getAttribute("width")).toBe("112");
    expect(img.getAttribute("height")).toBe("112");
    expect(
      (host.querySelector('input[type="number"]') as HTMLInputElement).value,
    ).toBe("3");
    expect(host.querySelector(".catalogPurchaseTotal")!.textContent).toContain(
      "4.950.000 ₫",
    );
  });
  it("replaces a failed image with an explicit failure state without losing quantity or total", async () => {
    await renderCheckout("broken-image");
    await act(async () => {
      host
        .querySelector(".catalogPurchaseImage img")!
        .dispatchEvent(new Event("error"));
    });
    expect(host.querySelector(".catalogPurchaseImage img")).toBeNull();
    expect(host.querySelector(".catalogPurchaseImage")!.textContent).toBe(
      "Chưa tải được ảnh",
    );
    expect(
      (host.querySelector('input[type="number"]') as HTMLInputElement).value,
    ).toBe("3");
    expect(host.querySelector(".catalogPurchaseTotal")!.textContent).toContain(
      "4.950.000 ₫",
    );
  });
  it("distinguishes missing media from a failed load", async () => {
    await renderCheckout();
    expect(host.querySelector(".catalogPurchaseImage img")).toBeNull();
    expect(host.querySelector(".catalogPurchaseImage")!.textContent).toBe(
      "Chưa có ảnh",
    );
  });
});

describe("AddToCart acknowledgement and concurrency", () => {
  it("adds the sole listed variant on the first click", async () => {
    state.change.mockResolvedValue(true);
    await renderAdd({ ...product, catalogOptions: ["Mẫu duy nhất"] });
    expect(host.querySelector("select")).toBeNull();
    await act(async () => buyButton().click());
    expect(state.change).toHaveBeenCalledWith({
      action: "merge",
      items: [{ productId: product.id, quantity: 1, variant: "Mẫu duy nhất", lineId: expect.any(String) }],
    });
    expect(host.querySelector("[data-location]")!.textContent).toBe("/cart");
  });
  it("stays on product and offers cart inspection after rejected acknowledgement", async () => {
    state.change.mockResolvedValue(false);
    await renderAdd();
    await act(async () => {
      buyButton().click();
    });
    expect(host.querySelector("[data-location]")!.textContent).toBe(
      "/products/headphones",
    );
    expect(host.querySelector('[role="status"]')!.textContent).toContain(
      "Chưa thêm được",
    );
    expect(host.querySelector('[role="status"] a')!.getAttribute("href")).toBe(
      "/cart",
    );
  });
  it("does not navigate or report success after a thrown mutation", async () => {
    state.change.mockRejectedValue(new Error("network"));
    await renderAdd();
    await act(async () => {
      buyButton().click();
    });
    expect(host.querySelector("[data-location]")!.textContent).toBe(
      "/products/headphones",
    );
    expect(host.querySelector('[role="status"]')!.textContent).toContain(
      "kiểm tra trước khi thử lại",
    );
  });
  it("fences rapid duplicate buy clicks until a positive acknowledgement, then opens cart", async () => {
    let resolve!: (value: boolean) => void;
    state.change.mockImplementation(
      () =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    await renderAdd();
    await act(async () => {
      buyButton().click();
      buyButton().click();
    });
    expect(state.change).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-location]")!.textContent).toBe(
      "/products/headphones",
    );
    await act(async () => {
      resolve(true);
    });
    expect(host.querySelector("[data-location]")!.textContent).toBe("/cart");
  });
});

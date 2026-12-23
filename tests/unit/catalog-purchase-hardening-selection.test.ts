import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { catalogCartSelection } from "../../src/features/products/catalog-purchase-selection";
import { AddToCart } from "../../src/features/cart/AddToCart";
import type { ContentRow } from "../../src/shared/public-content";
vi.mock("../../src/features/cart/cart-store", () => ({
  useCart: () => ({
    change: vi.fn(),
    busy: false,
    pending: false,
    loading: false,
    user: null,
    cached: false,
    online: true,
  }),
}));
const product = {
  body: "",
  id: "headphones",
  title: "Tai nghe",
  slug: "headphones",
  status: "published",
  market: "US",
  version: 2,
  orderable: true,
  listedPrice: 1650000,
  weightLb: 1.5,
  termsVersion: "v1",
  catalogOptions: ["Đen", "Trắng"],
} as ContentRow;
describe("catalog selection retained by shared cart entry", () => {
  it("retains quantity three and the exact selected variant", () => {
    expect(catalogCartSelection(product, 3, "Trắng", "line")).toEqual({
      productId: "headphones",
      quantity: 3,
      variant: "Trắng",
      lineId: "line",
    });
  });
  it.each([0, -1, 101, 1.5, NaN])(
    "rejects invalid quantity %s instead of silently replacing it with one",
    (quantity) => {
      expect(() =>
        catalogCartSelection(product, quantity, "Đen", "line"),
      ).toThrow();
    },
  );
  it.each(["", "Hồng"])("requires a current variant %s", (variant) =>
    expect(() => catalogCartSelection(product, 3, variant, "line")).toThrow(),
  );
  it("supports products without variants and rejects unexpected variants", () => {
    const plain = { ...product, catalogOptions: [] };
    expect(catalogCartSelection(plain, 3, "", "line").quantity).toBe(3);
    expect(() => catalogCartSelection(plain, 3, "Đen", "line")).toThrow();
  });
  it("rejects products no longer orderable before creating a cart selection", () => {
    expect(() =>
      catalogCartSelection({ ...product, orderable: false }, 3, "Đen", "line"),
    ).toThrow();
  });
  it("public purchase uses a button sharing selected fields and does not link to empty legacy checkout", () => {
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(AddToCart, { product, buyNow: true }),
      ),
    );
    expect(html).toContain("Số lượng");
    expect(html).toContain("Mẫu sản phẩm");
    expect(html).toContain("Chọn mua và xem giỏ");
    expect(html).not.toContain("/checkout");
    expect(html).toContain("disabled"); // Required variant remains an explicit choice.
  });
});

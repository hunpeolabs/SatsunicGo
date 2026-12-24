import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { catalogCartSelection } from "../../src/features/products/catalog-purchase-selection";
import { AddToCart } from "../../src/features/cart/AddToCart";
import { ProductDetails } from "../../src/features/content/ProductDetail";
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
        createElement(AddToCart, { product }),
      ),
    );
    expect(html).toContain("Số lượng");
    expect(html).toContain("Mẫu sản phẩm");
    expect(html).toContain("Yêu cầu mua hộ");
    expect(html).not.toContain("/checkout");
    expect(html).toContain("disabled"); // Required variant remains an explicit choice.
  });
  it("enables the listed purchase action with one variant before weight is configured", () => {
    const listed = { ...product, weightLb: undefined, catalogOptions: ["Đen"] };
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ProductDetails, { row: listed }),
      ),
    );
    expect(html).toContain("1.650.000");
    expect(html).toMatch(
      /<button[^>]*class="cartAddButton107">.*Yêu cầu mua hộ<\/button>/,
    );
    expect(html).not.toContain("/request?");
    expect(html).not.toContain("Chọn mẫu");
    expect(catalogCartSelection(listed, 1, "Đen", "line").productId).toBe(
      product.id,
    );
  });
  it("keeps quote-only products on the quote flow", () => {
    const quoteOnly = { ...product, orderable: false };
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ProductDetails, { row: quoteOnly }),
      ),
    );
    expect(html).toContain("Hỏi giá mua hộ");
    expect(html).toContain("/request?");
    expect(html).not.toContain("cartAddButton107");
  });
});

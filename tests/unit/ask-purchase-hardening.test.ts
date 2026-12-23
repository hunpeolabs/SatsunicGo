import { expect, it, vi } from "vitest";
import { stageAskRequest } from "../../src/features/ask/purchase-entry";
import type { CatalogChatChoice } from "../../packages/domain/catalog-chat";
import { catalogChatAction } from "../../packages/domain/catalog-chat";
const draft = {
  market: "US",
  items: [{ name: "Headphones", quantity: 1, variant: "" }],
  notes: "",
};
it("authenticated handoff never writes another owner's editor", () => {
  const setItem = vi.fn();
  stageAskRequest({ setItem }, "owner-a", draft);
  expect(setItem).toHaveBeenCalledExactlyOnceWith(
    "request-draft-handoff:owner-a",
    JSON.stringify(draft),
  );
});
it("storage denial remains a failure, not a successful navigation target", () => {
  expect(() =>
    stageAskRequest(
      {
        setItem() {
          throw Error("denied");
        },
      },
      null,
      draft,
    ),
  ).toThrow("denied");
});
it.each(["Sản phẩm theo ảnh", "Product from photo", "Product by the image"])(
  "rejects image-only placeholder without transferred files: %s",
  (name) => {
    const setItem = vi.fn();
    expect(() =>
      stageAskRequest({ setItem }, null, {
        ...draft,
        items: [{ ...draft.items[0], name }],
      }),
    ).toThrow("PHOTO_RESELECTION_REQUIRED");
    expect(setItem).not.toHaveBeenCalled();
  },
);
it.each([
  "xác nhận lựa chọn và thêm vào giỏ",
  "confirm selection and add to cart",
])("new explicit cart confirmation remains scoped: %s", (text) => {
  const scope = { ownerId: null, conversationId: null };
  const product: CatalogChatChoice["product"] = {
    id: "product-a",
    title: "Test product",
    slug: "test-product",
    status: "published" as const,
    market: "US",
    version: 1,
    orderable: true,
    listedPrice: 1000,
    termsVersion: "v1",
    catalogOptions: [],
  };
  const choice = {
    ...scope,
    createdAt: 1000,
    product,
    quantity: 2,
    variant: "",
  };
  expect(catalogChatAction(text, null, choice, scope, 1001)?.kind).toBe(
    "confirm",
  );
  expect(
    catalogChatAction(
      text,
      null,
      choice,
      { ownerId: "new-owner", conversationId: null },
      1001,
    )?.kind,
  ).not.toBe("confirm");
});
it.each([
  "không xác nhận lựa chọn và thêm vào giỏ",
  "confirm selection and add to cart?",
  "do not confirm selection and add to cart",
])("question or negation cannot confirm: %s", (text) => {
  expect(
    catalogChatAction(
      text,
      null,
      null,
      { ownerId: null, conversationId: null },
      1001,
    )?.kind,
  ).not.toBe("confirm");
});

import {
  catalogProductSchema,
  catalogSelectionSchema,
} from "../../../packages/domain/catalog-checkout";
import { requestSchema } from "../../../packages/domain";
import type { CartItem } from "../../../packages/domain/cart";

/** Freshness is checked before a reversible cart mutation, never a payment. */
export function admitAskCartSelection(
  product: unknown,
  selection: unknown,
  lineId: string,
): CartItem {
  const p = catalogProductSchema.parse(product),
    s = catalogSelectionSchema.parse(selection);
  if (
    p.version !== s.productVersion ||
    (p.catalogOptions.length
      ? !p.catalogOptions.includes(s.variant)
      : s.variant !== "") ||
    !Number.isSafeInteger(p.listedPrice * s.quantity) ||
    p.listedPrice * s.quantity > 1e12
  )
    throw Error("STALE_PURCHASE_SELECTION");
  return {
    lineId,
    productId: s.productId,
    variant: s.variant,
    quantity: s.quantity,
  };
}

/** Separate transfer slot: preparing an Ask handoff never overwrites an editor. */
export function stageAskRequest(
  storage: Pick<Storage, "setItem">,
  uid: string | null,
  draft: unknown,
) {
  const parsed = requestSchema.parse(draft);
  if (
    parsed.items.some((item) =>
      /^(sản phẩm theo ảnh|product (from|by) (the )?(photo|image))$/i.test(
        item.name.trim(),
      ),
    )
  )
    throw Error("PHOTO_RESELECTION_REQUIRED");
  storage.setItem(
    `request-draft-handoff:${uid ?? "anonymous"}`,
    JSON.stringify(parsed),
  );
  return "/request?from=ask";
}

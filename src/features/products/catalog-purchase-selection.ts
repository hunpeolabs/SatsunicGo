import {
  catalogProductSchema,
  catalogSelectionSchema,
} from "../../../packages/domain/catalog-checkout";
import { assertPurchaseMarketActive } from "../../../packages/domain/service-availability";
import type { ContentRow } from "../../shared/public-content";

/** Validate the exact selection before a cart operation; cart service owns price revalidation. */
export function catalogCartSelection(
  product: ContentRow,
  quantity: number,
  variant: string,
  lineId: string,
) {
  const parsed = catalogProductSchema.parse(product);
  assertPurchaseMarketActive(parsed.market);
  const selection = catalogSelectionSchema.parse({
    productId: product.id,
    productVersion: parsed.version,
    quantity,
    variant,
  });
  if (
    parsed.catalogOptions.length
      ? !parsed.catalogOptions.includes(selection.variant)
      : selection.variant !== ""
  )
    throw Error("INVALID_CATALOG_VARIANT");
  return {
    productId: selection.productId,
    quantity: selection.quantity,
    variant: selection.variant,
    lineId,
  };
}

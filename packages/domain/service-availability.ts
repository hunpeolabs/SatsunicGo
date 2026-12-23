/** Temporary commercial availability; historical schemas intentionally retain all markets. */
export const activePurchaseMarkets = ["US"] as const;
export const activeShippingDirections = ["US_VN"] as const;
export const purchaseUnavailableMessage =
  "Hiện chỉ hỗ trợ mua hàng từ Mỹ về Việt Nam.";
export const routeUnavailableMessage = "Chiều Việt Nam → Mỹ đang tạm ngừng.";
export function isPurchaseMarketActive(market: unknown): market is "US" {
  return market === activePurchaseMarkets[0];
}
export function isShippingDirectionActive(
  direction: unknown,
): direction is "US_VN" {
  return direction === activeShippingDirections[0];
}
export function assertPurchaseMarketActive(
  market: unknown,
): asserts market is "US" {
  if (!isPurchaseMarketActive(market))
    throw new Error(purchaseUnavailableMessage);
}

import { z } from "zod";
import { money, weightLbSchema } from "./index";
export { weightLbSchema };
const chatLink = (hosts: string[]) =>
  z
    .string()
    .trim()
    .max(500)
    .refine((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return (
          url.protocol === "https:" &&
          hosts.includes(url.hostname) &&
          !url.username &&
          !url.password &&
          url.pathname !== "/"
        );
      } catch {
        return false;
      }
    });
export const manualPurchaseConfigSchema = z
  .object({
    usdRateVnd: z.number().int().positive().max(1000000000),
    serviceFeeVnd: money,
    shippingPerLbVnd: money.positive(),
    bankName: z.string().trim().min(2).max(100),
    bankAccount: z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z-]{3,40}$/),
    bankHolder: z.string().trim().min(2).max(120),
    messengerUrl: chatLink(["m.me", "www.messenger.com"]).default(""),
    zaloUrl: chatLink(["zalo.me"]).default(""),
  })
  .strict();
export type ManualPurchaseConfig = z.infer<typeof manualPurchaseConfigSchema>;
export type OrderFees = Pick<
  ManualPurchaseConfig,
  "serviceFeeVnd" | "shippingPerLbVnd"
>;
export function defaultPurchaseFees(usdRateVnd: number): OrderFees {
  return {
    serviceFeeVnd: Math.ceil((1299 * usdRateVnd) / 100),
    shippingPerLbVnd: 5 * usdRateVnd,
  };
}
export type OrderPricing = OrderFees & {
  goodsVnd: number;
  weightLb: number;
  shippingVnd: number;
  totalVnd: number;
};
export function pricePurchase(
  lines: (
    | { unitPriceVnd: number; quantity: number; weightLb: number }
    | { goodsVnd: number; quantity: number; weightLb: number }
  )[],
  fees: OrderFees,
): OrderPricing {
  const goodsVnd = money.parse(
    lines.reduce(
      (sum, line) =>
        sum +
        ("goodsVnd" in line
          ? money.parse(line.goodsVnd)
          : money.parse(line.unitPriceVnd) * line.quantity),
      0,
    ),
  );
  const milliLb = lines.reduce(
    (sum, line) =>
      sum +
      Math.round(weightLbSchema.parse(line.weightLb) * 1000) *
        z.number().int().min(1).max(100).parse(line.quantity),
    0,
  );
  const serviceFeeVnd = money.parse(fees.serviceFeeVnd);
  const shippingPerLbVnd = money.positive().parse(fees.shippingPerLbVnd);
  const shippingVnd = money.parse(
    Number((BigInt(milliLb) * BigInt(shippingPerLbVnd) + 999n) / 1000n),
  );
  return {
    goodsVnd,
    weightLb: milliLb / 1000,
    serviceFeeVnd,
    shippingPerLbVnd,
    shippingVnd,
    totalVnd: money.parse(goodsVnd + serviceFeeVnd + shippingVnd),
  };
}
export function transferNote(id: string) {
  return `SG${id.replaceAll("-", "").slice(0, 20).toUpperCase()}`;
}

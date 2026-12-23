import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { buildCheckout } from "../../packages/domain/purchase-checkout";
import {
  pricePurchase,
  manualPurchaseConfigSchema,
  transferNote,
} from "../../packages/domain/us-purchase";
import { renderPurchaseReceipt } from "../../functions/src/purchase-pdf";
import { evolve } from "../../packages/domain";

const fees = { serviceFeeVnd: 324750, shippingPerLbVnd: 125000 };
const policy = {
  enabled: true,
  approved: true,
  version: 1,
  serviceBps: 0,
  termsVersion: "v1",
  effectiveFrom: 0,
  expiresAt: 100000,
  rates: {
    USD: { numerator: 250, denominator: 1 },
    JPY: { numerator: 170, denominator: 1 },
    KRW: { numerator: 20, denominator: 1 },
  },
};
const product = {
  title: "Sản phẩm Mỹ",
  slug: "san-pham-my",
  status: "published",
  market: "US",
  version: 1,
  orderable: true,
  listedPrice: 250000,
  termsVersion: "v1",
  catalogOptions: [],
  weightLb: 1.25,
};
const draftId = randomUUID();
const context = {
  id: randomUUID(),
  ownerId: "customer",
  now: 100,
  revision: 1,
  policy,
  fees,
  items: [
    { lineId: randomUUID(), productId: "listed", quantity: 2, variant: "" },
    {
      lineId: randomUUID(),
      productId: draftId,
      quantity: 2,
      variant: "",
      kind: "custom" as const,
      custom: {
        itemIndex: 0,
        draftId,
        name: "Món cần mua",
        market: "US" as const,
        unitSourceMinor: 4000,
        unitPriceVnd: 1000000,
        fxNumerator: 250,
        fxDenominator: 1,
        serviceBps: 0,
        weightLb: 0.375,
      },
    },
  ],
  products: { listed: product },
  drafts: {
    [draftId]: {
      ownerId: "customer",
      market: "US" as const,
      notes: "",
      items: [
        {
          name: "Món cần mua",
          quantity: 2,
          variant: "",
          unitSourceMinor: 4000,
          unitPriceVnd: 1000000,
          weightLb: 0.375,
        },
      ],
    },
  },
  orderIds: [randomUUID(), randomUUID()],
  recipient: {
    recipient: "Khách hàng",
    phone: "0900000000",
    country: "VN",
    provinceCode: "79",
    communeCode: "26734",
    province: "TP. Hồ Chí Minh",
    commune: "Phường Bến Thành",
    street: "Số 10 đường thử",
    note: "",
  },
  shipping: { state: "included" },
};
describe("US manual purchase order", () => {
  it("charges quantity, one order fee and total pounds in VND, conserving line allocations", () => {
    const { snapshot, orders } = buildCheckout(context);
    expect(snapshot.orderPricing).toEqual({
      goodsVnd: 2500000,
      weightLb: 3.25,
      ...fees,
      shippingVnd: 406250,
      totalVnd: 3231000,
    });
    expect(snapshot.total).toBe(3231000);
    expect(snapshot.lines.reduce((sum, line) => sum + line.service, 0)).toBe(
      fees.serviceFeeVnd,
    );
    expect(
      snapshot.lines.reduce((sum, line) => sum + line.shippingVnd!, 0),
    ).toBe(406250);
    expect(orders.reduce((sum, order) => sum + order.finalTotal!, 0)).toBe(
      snapshot.total,
    );
    expect(
      orders.every((order) => order.finalApproved && order.collected === 0),
    ).toBe(true);
    expect(() => evolve(orders[0], "claimPurchase", {}, 200)).toThrow();
    expect(
      evolve(
        { ...orders[0], collected: orders[0].finalTotal! },
        "claimPurchase",
        {},
        200,
      ).stage,
    ).toBe("PURCHASING");
  });
  it("keeps a fully paid custom order ready for shipping after receiving and packing", () => {
    const { orders } = buildCheckout(context);
    const custom = orders[1];
    let order = evolve(
      { ...custom, collected: custom.finalTotal! },
      "claimPurchase",
      {},
      200,
    );
    order = evolve(
      order,
      "recordPurchase",
      {
        quantity: 2,
        supplierOrder: "US-001",
        evidence: "Verified receipt",
        actualSourceMinor: 8000,
      },
      300,
    );
    order = evolve(
      order,
      "receive",
      { quantity: 2, condition: "good", evidence: "Verified package" },
      400,
    );
    order = evolve(
      order,
      "pack",
      {
        weightGrams: 400,
        dimensionsCm: [10, 10, 10],
        evidence: "Verified packing",
        checklist: true,
      },
      500,
    );
    expect(order.stage).toBe("READY_TO_SHIP");
    expect(order.finalApproved).toBe(true);
  });
  it("renders the frozen VND receipt including the manual shipping allocation", () => {
    const { snapshot } = buildCheckout(context);
    const pdf = renderPurchaseReceipt({
      id: snapshot.id,
      ownerId: snapshot.ownerId,
      lines: snapshot.lines,
      total: snapshot.total,
      provider: "manual",
      paymentMethod: "BANK_TRANSFER",
      reference: "BANK-0001",
      paidAt: 1000,
      purpose: "initial",
      previouslyPaid: 0,
      snapshotHash: "test",
      shipping: snapshot.shipping,
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("rejects an incomplete weight and unavailable market", () => {
    expect(() =>
      buildCheckout({
        ...context,
        products: { listed: { ...product, weightLb: undefined } },
      }),
    ).toThrow();
    expect(() =>
      buildCheckout({
        ...context,
        products: { listed: { ...product, market: "JP" } },
      }),
    ).toThrow();
  });
  it("rounds total shipping only once in whole VND and rejects invalid values", () => {
    expect(
      pricePurchase([{ unitPriceVnd: 1000, quantity: 3, weightLb: 0.001 }], {
        serviceFeeVnd: 0,
        shippingPerLbVnd: 1001,
      }),
    ).toMatchObject({ weightLb: 0.003, shippingVnd: 4, totalVnd: 3004 });
    expect(() =>
      pricePurchase([{ unitPriceVnd: 1, quantity: 0, weightLb: 1 }], fees),
    ).toThrow();
    expect(() =>
      pricePurchase([{ unitPriceVnd: 1, quantity: 1, weightLb: -1 }], fees),
    ).toThrow();
  });
  it("accepts configured chat links and keeps a stable transfer note", () => {
    const config = {
      ...fees,
      usdRateVnd: 25000,
      bankName: "Test Bank",
      bankAccount: "123456",
      bankHolder: "TEST",
      messengerUrl: "https://m.me/example",
      zaloUrl: "https://zalo.me/example",
    };
    expect(manualPurchaseConfigSchema.safeParse(config).success).toBe(true);
    expect(
      manualPurchaseConfigSchema.safeParse({
        ...config,
        messengerUrl: "https://m.me.evil.example/user",
      }).success,
    ).toBe(false);
    expect(transferNote(context.id)).toMatch(/^SG[A-F0-9]{20}$/);
  });
});

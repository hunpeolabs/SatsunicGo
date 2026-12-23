import { describe, expect, it } from "vitest";
import {
  activePurchaseMarkets,
  activeShippingDirections,
  isPurchaseMarketActive,
  isShippingDirectionActive,
} from "../../packages/domain/service-availability";
import { market } from "../../packages/domain";
import {
  activeShippingRates,
  satsunicgoReferenceRates,
  shippingRateConfigSchema,
  calculateShippingRate,
} from "../../packages/domain/shipping-rates";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { ShippingQuote } from "../../src/features/ask/ShippingQuote";
describe("temporary commercial availability", () => {
  it("keeps historical market parsing separate from new purchase admission", () => {
    expect(activePurchaseMarkets).toEqual(["US"]);
    expect(activeShippingDirections).toEqual(["US_VN"]);
    for (const value of ["US", "JP", "KR"])
      expect(market.parse(value)).toBe(value);
    for (const value of ["JP", "KR", "VN", undefined, null, "us", "US "])
      expect(isPurchaseMarketActive(value)).toBe(false);
    expect(isPurchaseMarketActive("US")).toBe(true);
    expect(isShippingDirectionActive("VN_US")).toBe(false);
  });
  it("projects only US tariffs without mutating stored rates or changing price semantics", () => {
    const saved = structuredClone(satsunicgoReferenceRates);
    const active = activeShippingRates(saved)!;
    expect(shippingRateConfigSchema.safeParse(active).success).toBe(true);
    expect(active.rows.every((row) => row.direction === "US_VN")).toBe(true);
    expect(JSON.stringify(active)).not.toMatch(/Việt Nam → Mỹ|vietcargo/i);
    expect(saved).toEqual(satsunicgoReferenceRates);
    for (const row of active.rows) {
      const input = {
        direction: row.direction,
        warehouse: row.warehouse,
        service: row.service,
        rowId: row.id,
        weightGrams: 1500,
      };
      expect(calculateShippingRate(active, input)).toEqual(
        calculateShippingRate(saved, input),
      );
    }
    expect(
      activeShippingRates({
        ...saved,
        rows: saved.rows.filter((row) => row.direction === "VN_US"),
      }),
    ).toBeNull();
  });
  it("blocks paused Ask quotes with an active-route recovery link", () => {
    const html = renderToString(
      createElement(
        MemoryRouter,
        null,
        createElement(ShippingQuote, {
          snapshot: {
            version: null,
            origin: "reference",
            config: satsunicgoReferenceRates,
          },
          direction: "VN_US",
          question: "gửi 2 kg Việt Nam đi Mỹ",
          vi: true,
        }),
      ),
    );
    expect(html).toContain("đang tạm ngừng");
    expect(html).toContain('href="/fees"');
    expect(html).not.toContain("Cước vận chuyển dự tính");
    expect(html).not.toContain("<input");
  });
});

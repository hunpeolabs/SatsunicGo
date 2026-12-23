import { describe, expect, it } from "vitest";
import {
  activeShippingRates,
  calculateShippingRate,
  satsunicgoReferenceRates as rates,
  shippingRateConfigSchema,
  storedShippingRateConfigSchema,
} from "../../packages/domain/shipping-rates";

const legacyConfig = () => ({
  ...structuredClone(rates),
  sourceLabel: rates.sourceLabel.replace("Satsunicgo", "VietCargo"),
  sourceUrls: [
    "https://www.vietcargo.vn/bang-gia-gui-hang-tu-viet-nam-di-my/",
    "https://www.vietcargo.vn/bang-gia-ship-hang-tu-my/",
  ],
});

describe("shipping brand write and stored-read boundaries", () => {
  it("new default data has the requested brand and no legacy source links", () => {
    expect(rates.sourceLabel).toMatch(/^Satsunicgo ·/);
    expect(rates.sourceUrls).toEqual([]);
    expect(JSON.stringify(rates)).not.toMatch(/viet[ _-]?cargo/i);
  });

  it("normalizes old persisted metadata without mutating the snapshot or prices", () => {
    const original = legacyConfig();
    const before = structuredClone(original);
    const normalized = storedShippingRateConfigSchema.parse(original);
    expect(normalized).toEqual(rates);
    expect(original).toEqual(before);
    for (const row of rates.rows) {
      const input = {
        direction: row.direction,
        warehouse: row.warehouse,
        service: row.service,
        rowId: row.id,
        weightGrams: row.minGrams,
      };
      expect(calculateShippingRate(normalized, input)).toEqual(
        calculateShippingRate(before, input),
      );
    }
  });

  it.each(["vietcargo", "VIETCARGO", "Viet Cargo", "Viet-Cargo", "viet_cargo"])(
    "legacy text %s is normalized on stored reads but rejected on new writes",
    (brand) => {
      const config = structuredClone(rates);
      config.sourceLabel = `${brand} · 10/2026`;
      config.conditions[0] = `${brand}: ${config.conditions[0]}`;
      config.rows[0].label = `${brand} 1 kg`;
      expect(shippingRateConfigSchema.safeParse(config).success).toBe(false);
      const result = storedShippingRateConfigSchema.parse(config);
      expect(result.sourceLabel).toBe("Satsunicgo · 10/2026");
      expect(JSON.stringify(result)).not.toMatch(/viet[ _-]?cargo/i);
      expect(result.rows[0].id).toBe(config.rows[0].id);
    },
  );

  it.each([
    "http://satsunicgo.web.app/fees",
    "https://satsunicgo.web.app.evil.example/fees",
    "https://evil.example/",
    "https://user@satsunicgo.web.app/fees",
    "https://satsunicgo.web.app:444/fees",
    "https://www.vietcargo.vn/unrecognized",
    "https://user@www.vietcargo.vn/bang-gia-ship-hang-tu-my/",
    "not-a-url",
  ])("both parsers reject unsafe or unrecognized source %s", (url) => {
    const config = { ...structuredClone(rates), sourceUrls: [url] };
    expect(shippingRateConfigSchema.safeParse(config).success).toBe(false);
    expect(storedShippingRateConfigSchema.safeParse(config).success).toBe(
      false,
    );
  });

  it("only the verified Satsunicgo HTTPS origin is accepted on new writes", () => {
    const config = {
      ...structuredClone(rates),
      sourceUrls: ["https://satsunicgo.web.app/fees"],
    };
    expect(shippingRateConfigSchema.parse(config)).toEqual(config);
    expect(storedShippingRateConfigSchema.parse(config)).toEqual(config);
    expect(shippingRateConfigSchema.safeParse(legacyConfig()).success).toBe(
      false,
    );
  });

  it("normalization does not hide malformed prices, duplicate IDs or unknown fields", () => {
    const mutations = [
      (c: ReturnType<typeof legacyConfig>) => {
        c.rows[0].amountMinor = -1;
      },
      (c: ReturnType<typeof legacyConfig>) => {
        c.rows[1].id = c.rows[0].id;
      },
      (c: ReturnType<typeof legacyConfig>) => {
        Object.assign(c, { injected: true });
      },
    ];
    for (const mutate of mutations) {
      const config = legacyConfig();
      mutate(config);
      expect(storedShippingRateConfigSchema.safeParse(config).success).toBe(
        false,
      );
    }
    const tooManyUrls = legacyConfig();
    tooManyUrls.sourceUrls.push(tooManyUrls.sourceUrls[0]);
    expect(storedShippingRateConfigSchema.safeParse(tooManyUrls).success).toBe(
      false,
    );
  });

  it("public persisted read returns clean branding and the original publication version", async () => {
    const { readPublicShippingRates } =
      await import("../../functions/src/shipping-rates");
    const db = {
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => ({ version: 7, config: legacyConfig() }),
        }),
      }),
    };
    await expect(
      readPublicShippingRates(
        db as unknown as Parameters<typeof readPublicShippingRates>[0],
      ),
    ).resolves.toEqual({
      version: 7,
      config: activeShippingRates(rates),
      origin: "published",
    });
  });
});

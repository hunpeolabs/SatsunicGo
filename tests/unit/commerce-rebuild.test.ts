import { assertDemoEnvironment } from "../../scripts/demo-guard.mjs";
import { describe, expect, it } from "vitest";
import {
  adjustStock,
  availableStock,
  canTransition,
  commerceCommandSchema,
  commerceReadRoles,
  commerceWriteRoles,
  lotSellable,
  saleTransitions,
  stockKey,
  transferTransitions,
} from "../../packages/domain/commerce";
import { commerceLegacyTarget } from "../../packages/domain/commerce-routes";

const balance = {
  skuId: "sku",
  locationId: "warehouse",
  bin: "A1",
  lotId: "",
  onHand: 10,
  reserved: 0,
  version: 1,
};
describe("commerce stock invariants", () => {
  it("reserves, fulfils and releases inventory while retaining lot/site identity", () => {
    const reserved = adjustStock(balance, 0, 6);
    expect(availableStock(reserved, true)).toBe(4);
    expect(adjustStock(reserved, -6, -6)).toMatchObject({
      onHand: 4,
      reserved: 0,
      version: 3,
    });
    expect(adjustStock(reserved, 0, -6)).toMatchObject({
      onHand: 10,
      reserved: 0,
      version: 3,
    });
    expect(stockKey(balance)).toBe("sku_warehouse_A1_-");
  });
  it("rejects negative, over-reserved and fractional stock", () => {
    for (const [onHand, reserved] of [
      [-11, 0],
      [0, 11],
      [0.5, 0],
      [0, -1],
    ])
      expect(() => adjustStock(balance, onHand, reserved)).toThrow();
  });
  it("does not sell held and expired lots, including previously reserved balances", () => {
    expect(lotSellable({ status: "held", expiresAt: 0 }, 100)).toBe(false);
    expect(lotSellable({ status: "released", expiresAt: 100 }, 100)).toBe(
      false,
    );
    expect(lotSellable({ status: "released", expiresAt: 101 }, 100)).toBe(true);
    expect(availableStock(adjustStock(balance, 0, 4), false)).toBe(0);
  });
  it("rejects dispatch or receipt before their prerequisite stages", () => {
    expect(canTransition("reserved", "dispatched", saleTransitions)).toBe(
      false,
    );
    expect(canTransition("packed", "dispatched", saleTransitions)).toBe(true);
    expect(canTransition("planned", "received", transferTransitions)).toBe(
      false,
    );
    expect(canTransition("received", "received", transferTransitions)).toBe(
      false,
    );
  });
  it("enforces strict command input and denies direct ledger mutation roles", () => {
    const command = {
      operationId: "7b927d47-af8f-47e3-b32f-2165977d0320",
      id: "order",
      expectedVersion: 1,
      action: "receivePurchase",
      payload: { line: 0, locationId: "warehouse", bin: "A1", quantity: 1 },
    };
    expect(commerceCommandSchema.safeParse(command).success).toBe(true);
    expect(
      commerceCommandSchema.safeParse({
        ...command,
        payload: { ...command.payload, quantity: 0 },
      }).success,
    ).toBe(false);
    expect(
      commerceCommandSchema.safeParse({ ...command, roles: ["OWNER"] }).success,
    ).toBe(false);
    expect(commerceWriteRoles.movements).toEqual([]);
    expect(commerceReadRoles.contacts).not.toContain("BUYER");
  });
});
describe("legacy CRM links", () => {
  const mappings = [
    ["overview", "dashboard/overview"],
    ["activity", "dashboard/activity"],
    ["orders", "orders/all"],
    ["changes", "orders/changes"],
    ["purchasing", "purchasing/sourcing"],
    ["warehouse", "warehouses/receiving"],
    ["shipping", "warehouses/shipping"],
    ["returns", "orders/returns"],
    ["refunds", "settings/refunds"],
    ["finance", "settings/billing"],
    ["documents", "settings/documents"],
    ["customers", "customers/registered"],
    ["follow-ups", "customers/follow-ups"],
    ["support", "help/tickets"],
    ["content", "products/editor"],
    ["campaigns", "products/campaigns"],
    ["membership", "settings/membership"],
    ["staff", "settings/team"],
    ["shipping-rates", "settings/shipping-rates"],
    ["settings", "settings/company"],
  ];
  it.each(mappings)("maps %s to %s with query and hash", (old, target) =>
    expect(
      commerceLegacyTarget(`/crm/${old}`, "?order=abc&queue=holds", "#detail"),
    ).toBe(`/crm/${target}?order=abc&queue=holds#detail`),
  );
  it("retains customer detail and Studio paths without redirect loops", () => {
    expect(
      commerceLegacyTarget("/crm/customers/user-1", "?x=1", "#contact"),
    ).toBe("/crm/customers/shoppers/user-1?x=1#contact");
    expect(commerceLegacyTarget("/crm/customers/shoppers/user-1")).toBeNull();
    expect(commerceLegacyTarget("/crm/studio/post-2/preview")).toBeNull();
  });
});

it("permits missing-only seeding on the explicitly shared demo hosts without widening default reset guards", () => {
  const env = {
    GCLOUD_PROJECT: "demo-satsunicgo",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19207",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:18207",
  };
  expect(() => assertDemoEnvironment(env)).toThrow();
  expect(() => assertDemoEnvironment(env, { allowShared: true })).not.toThrow();
  expect(() =>
    assertDemoEnvironment(
      { ...env, GCLOUD_PROJECT: "satsunicgo" },
      { allowShared: true },
    ),
  ).toThrow();
});

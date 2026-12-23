import { z } from "zod";
import { money } from "./index";

export const commerceId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,79}$/);
const text = z.string().trim().min(1).max(160);
const note = z.string().trim().max(2000);
export const quantity = z.number().int().min(1).max(1_000_000);
export const nonnegativeQuantity = z.number().int().min(0).max(1_000_000);
const optionalId = commerceId.or(z.literal("")).default("");
export const balanceKey = z
  .string()
  .regex(
    /^[A-Za-z0-9-]{1,80}_[A-Za-z0-9-]{1,80}_[A-Za-z0-9-]{1,80}_[A-Za-z0-9-]{1,80}$/,
  );
export const stockIdentity = z
  .object({
    skuId: commerceId,
    locationId: commerceId,
    bin: commerceId,
    lotId: optionalId,
  })
  .strict();
export type StockIdentity = z.infer<typeof stockIdentity>;
export function stockKey(identity: StockIdentity) {
  return `${identity.skuId}_${identity.locationId}_${identity.bin}_${identity.lotId || "-"}`;
}
export const stockBalance = stockIdentity
  .extend({
    onHand: nonnegativeQuantity,
    reserved: nonnegativeQuantity,
    version: z.number().int().positive(),
  })
  .strict();
export type StockBalance = z.infer<typeof stockBalance>;
export function adjustStock(
  current: StockBalance,
  onHandDelta: number,
  reservedDelta: number,
): StockBalance {
  const next = stockBalance.parse({
    ...current,
    onHand: current.onHand + onHandDelta,
    reserved: current.reserved + reservedDelta,
    version: current.version + 1,
  });
  if (next.reserved > next.onHand) throw Error("INSUFFICIENT_STOCK");
  return next;
}
export const availableStock = (
  balance: Pick<StockBalance, "onHand" | "reserved">,
  sellable: boolean,
) => (sellable ? balance.onHand - balance.reserved : 0);
export const lotSellable = (
  lot: { status: string; expiresAt: number } | undefined,
  now: number,
) =>
  Boolean(
    lot && lot.status === "released" && (!lot.expiresAt || lot.expiresAt > now),
  );
export const collectionNames = {
  skus: "commerceSkus",
  locations: "commerceLocations",
  balances: "commerceStockBalances",
  movements: "commerceStockMovements",
  lots: "commerceLots",
  recipes: "commerceBillsOfMaterials",
  suppliers: "commerceSuppliers",
  materials: "commerceMaterials",
  purchaseOrders: "commercePurchaseOrders",
  transfers: "commerceTransfers",
  counts: "commerceStockCounts",
  contacts: "commerceContacts",
  sales: "commerceStockSales",
  reservations: "commerceStockReservations",
  returns: "commerceStockReturns",
  settings: "commerceSettings",
} as const;
export type CommerceKind = keyof typeof collectionNames;
const manage = ["OWNER", "OPERATIONS_MANAGER"];
const inventory = [...manage, "WAREHOUSE"];
const buying = [...manage, "BUYER"];
const finance = ["OWNER", "FINANCE"];
const care = [...manage, "SUPPORT"];
export const commerceReadRoles: Record<CommerceKind, readonly string[]> = {
  skus: [...inventory, "BUYER", "FINANCE", "CONTENT_EDITOR"],
  locations: [...inventory, "BUYER"],
  balances: [...inventory, "BUYER"],
  movements: inventory,
  lots: inventory,
  recipes: inventory,
  suppliers: buying,
  materials: [...inventory, "BUYER"],
  purchaseOrders: buying,
  transfers: inventory,
  counts: inventory,
  contacts: care,
  sales: [...manage, "WAREHOUSE", "FINANCE"],
  reservations: inventory,
  returns: [...inventory, "FINANCE"],
  settings: [...manage, "FINANCE"],
};
export const commerceWriteRoles: Record<CommerceKind, readonly string[]> = {
  skus: manage,
  locations: manage,
  balances: inventory,
  movements: [],
  lots: inventory,
  recipes: manage,
  suppliers: buying,
  materials: buying,
  purchaseOrders: buying,
  transfers: inventory,
  counts: inventory,
  contacts: care,
  sales: inventory,
  reservations: [],
  returns: inventory,
  settings: ["OWNER"],
};
const sku = z
  .object({
    name: text,
    code: text,
    unit: text,
    category: text,
    productId: optionalId,
    variant: z.string().trim().max(160).default(""),
    reorderLevel: nonnegativeQuantity,
    supplierId: optionalId,
    reorderQuantity: quantity,
  })
  .strict();
const location = z
  .object({
    name: text,
    code: text,
    address: note,
    capacity: nonnegativeQuantity,
  })
  .strict();
const supplier = z
  .object({
    name: text,
    email: z.email().or(z.literal("")),
    phone: z.string().trim().max(50),
    contact: text,
    leadDays: z.number().int().min(0).max(365),
    favorite: z.boolean(),
    notes: note,
  })
  .strict();
const material = z
  .object({
    name: text,
    skuId: commerceId,
    supplierId: commerceId,
    costVnd: money,
    unit: text,
  })
  .strict();
const contact = z
  .object({
    name: text,
    segment: z.enum(["business", "shopper"]),
    email: z.email().or(z.literal("")),
    phone: z.string().trim().max(50),
    linkedUserId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,128}$/)
      .or(z.literal(""))
      .default(""),
    notes: note,
    tags: z.array(text).max(20),
  })
  .strict();
const recipe = z
  .object({
    name: text,
    skuId: commerceId,
    components: z
      .array(z.object({ skuId: commerceId, quantity }).strict())
      .min(1)
      .max(20),
  })
  .strict();
const settings = z
  .object({
    name: text,
    timezone: z.literal("Asia/Ho_Chi_Minh"),
    currency: z.literal("VND"),
    expiryAlertDays: z.number().int().min(1).max(365),
    revenueGoalVnd: money,
  })
  .strict();
export const masterSchemas = {
  skus: sku,
  locations: location,
  suppliers: supplier,
  materials: material,
  contacts: contact,
  recipes: recipe,
  settings,
} as const;
const purchaseLine = z
  .object({ skuId: commerceId, quantity, unitCostVnd: money })
  .strict();
const saleLine = z
  .object({ balanceId: balanceKey, quantity, unitPriceVnd: money })
  .strict();
const allocation = z.object({ balanceId: balanceKey, quantity }).strict();
const purchaseOrder = z
  .object({
    supplierId: commerceId,
    name: text,
    eta: z.number().int().nonnegative(),
    notes: note,
    lines: z.array(purchaseLine).min(1).max(20),
  })
  .strict();
const sale = z
  .object({
    name: text,
    contactId: commerceId,
    channel: z.enum(["retail", "wholesale", "studio"]),
    lines: z.array(saleLine).min(1).max(20),
  })
  .strict();
const lot = z
  .object({
    name: text,
    skuId: commerceId,
    locationId: commerceId,
    bin: commerceId,
    manufacturedAt: z.number().int().nonnegative(),
    expiresAt: z.number().int().nonnegative(),
    qaChecklist: z.array(text).min(1).max(20),
    source: z.enum(["supplier", "production"]),
    recipeId: optionalId,
    outputQuantity: nonnegativeQuantity.default(0),
    consumes: z.array(allocation).max(20).default([]),
  })
  .strict();
const transfer = z
  .object({
    name: text,
    sourceBalanceId: balanceKey,
    destinationLocationId: commerceId,
    destinationBin: commerceId,
    quantity,
  })
  .strict();
const count = z
  .object({
    name: text,
    locationId: commerceId,
    balanceIds: z.array(balanceKey).min(1).max(40),
    assigneeId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  })
  .strict();
const stockReturn = z
  .object({
    name: text,
    saleId: commerceId,
    line: z.number().int().min(0).max(19),
    quantity,
    reason: note.min(1),
  })
  .strict();
const commandBase = {
  operationId: z.uuid(),
  id: commerceId,
  expectedVersion: z.number().int().nonnegative(),
};
export const commerceCommandSchema = z.discriminatedUnion("action", [
  z
    .object({
      ...commandBase,
      action: z.literal("saveMaster"),
      kind: z.enum([
        "skus",
        "locations",
        "suppliers",
        "materials",
        "contacts",
        "recipes",
        "settings",
      ]),
      payload: z.unknown(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("openingBalance"),
      payload: stockIdentity.extend({ quantity, reason: note.min(1) }).strict(),
    })
    .strict(),
  z
    .object({ ...commandBase, action: z.literal("createLot"), payload: lot })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("lotDecision"),
      payload: z
        .object({
          status: z.enum(["released", "held"]),
          reason: note.min(1),
          completedChecks: z.array(text).max(20),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("createPurchase"),
      payload: purchaseOrder,
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("purchaseState"),
      payload: z
        .object({ status: z.enum(["sent", "cancelled"]), reason: note })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("receivePurchase"),
      payload: z
        .object({
          line: z.number().int().min(0).max(19),
          locationId: commerceId,
          bin: commerceId,
          lotId: optionalId,
          quantity,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("createTransfer"),
      payload: transfer,
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("transferState"),
      payload: z
        .object({ status: z.enum(["dispatched", "received", "cancelled"]) })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("createCount"),
      payload: count,
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("recordCount"),
      payload: z
        .object({
          actual: z
            .array(
              z
                .object({
                  balanceId: balanceKey,
                  quantity: nonnegativeQuantity,
                })
                .strict(),
            )
            .min(1)
            .max(40),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("cancelCount"),
      payload: z.object({ reason: note.min(1) }).strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("completeCount"),
      payload: z.object({ reason: note.min(1) }).strict(),
    })
    .strict(),
  z
    .object({ ...commandBase, action: z.literal("createSale"), payload: sale })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("saleState"),
      payload: z
        .object({
          status: z.enum([
            "picked",
            "packed",
            "dispatched",
            "delivered",
            "cancelled",
          ]),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("recordSaleCancellationRefund"),
      payload: z
        .object({
          amount: money.positive(),
          reference: text,
          evidence: note.min(1),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("confirmSalePayment"),
      payload: z
        .object({ amount: money, reference: text, evidence: note.min(1) })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("createReturn"),
      payload: stockReturn,
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("recordStockRefund"),
      payload: z
        .object({
          amount: money.positive(),
          reference: text,
          evidence: note.min(1),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...commandBase,
      action: z.literal("inspectReturn"),
      payload: z
        .object({
          disposition: z.enum(["restock", "quarantine", "reject"]),
          notes: note.min(1),
        })
        .strict(),
    })
    .strict(),
]);
export type CommerceCommand = z.infer<typeof commerceCommandSchema>;
export function canTransition(
  current: string,
  next: string,
  transitions: Readonly<Record<string, readonly string[]>>,
) {
  return transitions[current]?.includes(next) ?? false;
}
export const purchaseTransitions = {
  draft: ["sent", "cancelled"],
  sent: ["cancelled"],
  partial: ["cancelled"],
};
export const transferTransitions = {
  planned: ["dispatched", "cancelled"],
  dispatched: ["received"],
};
export const saleTransitions = {
  reserved: ["picked", "cancelled"],
  picked: ["packed", "cancelled"],
  packed: ["dispatched", "cancelled"],
  dispatched: ["delivered"],
};
export const financeRoles = finance;
export function uniqueKeys<T>(
  entries: readonly T[],
  key: (entry: T) => string,
) {
  return new Set(entries.map(key)).size === entries.length;
}

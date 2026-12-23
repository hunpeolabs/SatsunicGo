import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, afterAll, expect, it } from "vitest";
import type { CallableRequest } from "firebase-functions/v2/https";
import {
  initializeTestEnvironment,
  assertFails,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { readFileSync } from "node:fs";
import { demoFirestoreEndpoint } from "../helpers/demo-environment";
const projectId = `demo-satsunicgo-commerce-${randomUUID().slice(0, 8)}`;
const owner = "owner",
  warehouse = "warehouse",
  finance = "finance",
  buyer = "buyer",
  support = "support";
let app: ReturnType<typeof initializeApp>,
  db: ReturnType<typeof getFirestore>,
  api: typeof import("../../functions/src/commerce");
let testEnvironment: Awaited<ReturnType<typeof initializeTestEnvironment>>;
function request(uid: string, data: unknown, mfa = true) {
  return {
    auth: {
      uid,
      token: {
        email_verified: true,
        auth_time: Math.floor(Date.now() / 1000),
        firebase: {
          sign_in_provider: "google.com",
          ...(mfa ? { sign_in_second_factor: "phone" } : {}),
        },
      },
    },
    data,
  } as CallableRequest;
}
const command = (
  action: string,
  id: string,
  expectedVersion: number,
  payload: unknown,
  kind?: string,
) => ({
  action,
  id,
  expectedVersion,
  payload,
  operationId: randomUUID(),
  ...(kind ? { kind } : {}),
});
const run = (uid: string, body: unknown, mfa = true) =>
  api.commerceCommand.run(request(uid, body, mfa));
const master = (kind: string, id: string, payload: unknown) =>
  run(owner, command("saveMaster", id, 0, payload, kind));
const read = async (collection: string, id: string) =>
  (await db.doc(`${collection}/${id}`).get()).data()!;
const key = "sku_loc_A1_-";
beforeAll(async () => {
  const endpoint = demoFirestoreEndpoint(process.env);
  app = initializeApp({ projectId });
  db = getFirestore(app);
  api = await import("../../functions/src/commerce");
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: { ...endpoint, rules: readFileSync("firestore.rules", "utf8") },
  });
  for (const [uid, role] of [
    [owner, "OWNER"],
    [warehouse, "WAREHOUSE"],
    [finance, "FINANCE"],
    [buyer, "BUYER"],
    [support, "SUPPORT"],
  ])
    await db.doc(`staffAccess/${uid}`).set({ active: true, roles: [role] });
});
afterAll(async () => {
  await testEnvironment?.clearFirestore();
  await testEnvironment?.cleanup();
  if (app) await deleteApp(app);
});
it("enforces roles and direct-read/write denial, then records durable purchase, stock sale, transfer and count transitions", async () => {
  await master("locations", "loc", {
    name: "Kho A",
    code: "A",
    address: "",
    capacity: 0,
  });
  await master("locations", "dest", {
    name: "Kho B",
    code: "B",
    address: "",
    capacity: 0,
  });
  await master("suppliers", "supplier", {
    name: "Nhà cung cấp",
    contact: "Người liên hệ",
    email: "",
    phone: "",
    leadDays: 2,
    favorite: false,
    notes: "",
  });
  await master("skus", "sku", {
    name: "Hàng kiểm tra",
    code: "SKU",
    unit: "cái",
    category: "Hàng thử",
    productId: "",
    variant: "",
    reorderLevel: 2,
    supplierId: "supplier",
    reorderQuantity: 5,
  });
  await master("contacts", "contact", {
    name: "Khách kiểm tra",
    segment: "shopper",
    email: "fixture@example.invalid",
    phone: "",
    linkedUserId: "",
    notes: "",
    tags: [],
  });
  const opening = command("openingBalance", "opening", 0, {
    skuId: "sku",
    locationId: "loc",
    bin: "A1",
    lotId: "",
    quantity: 10,
    reason: "Kiểm đếm đầu kỳ",
  });
  await expect(run(support, opening)).rejects.toMatchObject({
    code: "permission-denied",
  });
  await expect(run(owner, opening, false)).rejects.toMatchObject({
    code: "failed-precondition",
  });
  const opened = await run(owner, opening);
  expect(await run(owner, opening)).toEqual(opened);
  await expect(
    run(owner, {
      ...opening,
      payload: { ...(opening.payload as object), quantity: 9 },
    }),
  ).rejects.toMatchObject({ code: "failed-precondition" });
  expect(await read("commerceStockBalances", key)).toMatchObject({
    onHand: 10,
    reserved: 0,
    version: 1,
  });
  const browser = testEnvironment.authenticatedContext(owner).firestore();
  await assertFails(getDoc(doc(browser, "commerceStockBalances", key)));
  await assertFails(
    setDoc(doc(browser, "commerceStockBalances", key), { onHand: 99 }),
  );
  await expect(
    api.listCommerceRecords.run(request(buyer, { kind: "contacts" })),
  ).rejects.toMatchObject({ code: "permission-denied" });
  const reserve = (id: string) =>
    command("createSale", id, 0, {
      name: id,
      contactId: "contact",
      channel: "retail",
      lines: [{ balanceId: key, quantity: 6, unitPriceVnd: 1000 }],
    });
  const concurrent = await Promise.allSettled([
    run(owner, reserve("sale-a")),
    run(owner, reserve("sale-b")),
  ]);
  expect(
    concurrent.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  const saleId = (await db.collection("commerceStockSales").get()).docs[0].id;
  expect(await read("commerceStockBalances", key)).toMatchObject({
    onHand: 10,
    reserved: 6,
  });
  await run(warehouse, command("saleState", saleId, 1, { status: "picked" }));
  await run(warehouse, command("saleState", saleId, 2, { status: "packed" }));
  await expect(
    run(warehouse, command("saleState", saleId, 3, { status: "dispatched" })),
  ).rejects.toMatchObject({ code: "failed-precondition" });
  await expect(
    run(
      warehouse,
      command("confirmSalePayment", saleId, 3, {
        amount: 6000,
        reference: "REF-1",
        evidence: "Bank confirmation",
      }),
    ),
  ).rejects.toMatchObject({ code: "permission-denied" });
  await run(
    finance,
    command("confirmSalePayment", saleId, 3, {
      amount: 6000,
      reference: "REF-1",
      evidence: "Bank confirmation",
    }),
  );
  await run(
    warehouse,
    command("saleState", saleId, 4, { status: "dispatched" }),
  );
  await run(
    warehouse,
    command("saleState", saleId, 5, { status: "delivered" }),
  );
  expect(await read("commerceStockBalances", key)).toMatchObject({
    onHand: 4,
    reserved: 0,
  });
  await run(
    buyer,
    command("createPurchase", "po", 0, {
      name: "Đơn mua",
      supplierId: "supplier",
      eta: 0,
      notes: "",
      lines: [{ skuId: "sku", quantity: 5, unitCostVnd: 100 }],
    }),
  );
  await run(
    buyer,
    command("purchaseState", "po", 1, { status: "sent", reason: "" }),
  );
  const receipt = command("receivePurchase", "po", 2, {
    line: 0,
    locationId: "loc",
    bin: "A1",
    lotId: "",
    quantity: 2,
  });
  await run(buyer, receipt);
  await run(buyer, receipt);
  expect(await read("commercePurchaseOrders", "po")).toMatchObject({
    status: "partial",
    lines: [{ skuId: "sku", quantity: 5, received: 2, unitCostVnd: 100 }],
  });
  await expect(
    run(
      buyer,
      command("receivePurchase", "po", 2, {
        line: 0,
        locationId: "loc",
        bin: "A1",
        quantity: 1,
      }),
    ),
  ).rejects.toMatchObject({ code: "aborted" });
  await run(
    buyer,
    command("receivePurchase", "po", 3, {
      line: 0,
      locationId: "loc",
      bin: "A1",
      quantity: 3,
    }),
  );
  expect(await read("commerceStockBalances", key)).toMatchObject({ onHand: 9 });
  await run(
    warehouse,
    command("createTransfer", "transfer", 0, {
      name: "Chuyển",
      sourceBalanceId: key,
      destinationLocationId: "dest",
      destinationBin: "B1",
      quantity: 3,
    }),
  );
  await run(
    warehouse,
    command("transferState", "transfer", 1, { status: "dispatched" }),
  );
  expect(await read("commerceStockBalances", key)).toMatchObject({ onHand: 6 });
  await run(
    warehouse,
    command("transferState", "transfer", 2, { status: "received" }),
  );
  expect(await read("commerceStockBalances", "sku_dest_B1_-")).toMatchObject({
    onHand: 3,
  });
  await run(
    warehouse,
    command("createCount", "count", 0, {
      name: "Kiểm kê",
      locationId: "loc",
      balanceIds: [key],
      assigneeId: warehouse,
    }),
  );
  await run(
    warehouse,
    command("recordCount", "count", 1, {
      actual: [{ balanceId: key, quantity: 5 }],
    }),
  );
  await run(
    owner,
    command("completeCount", "count", 2, { reason: "Đã kiểm đếm" }),
  );
  expect(await read("commerceStockBalances", key)).toMatchObject({ onHand: 5 });
  await run(
    warehouse,
    command("createReturn", "return", 0, {
      name: "Hàng trả",
      saleId,
      line: 0,
      quantity: 1,
      reason: "Kiểm tra hàng trả",
    }),
  );
  await run(
    warehouse,
    command("inspectReturn", "return", 1, {
      disposition: "restock",
      notes: "Hàng nguyên vẹn",
    }),
  );
  await run(
    finance,
    command("recordStockRefund", "return", 2, {
      amount: 1000,
      reference: "REF-2",
      evidence: "Bank confirmation",
    }),
  );
  expect(await read("commerceStockBalances", key)).toMatchObject({ onHand: 6 });
  expect(await read("commerceStockReturns", "return")).toMatchObject({
    refundStatus: "reconciled",
  });
  await run(
    owner,
    command("createLot", "lot", 0, {
      name: "Lô kiểm tra",
      skuId: "sku",
      locationId: "loc",
      bin: "A1",
      manufacturedAt: 0,
      expiresAt: Date.now() + 86400000,
      qaChecklist: ["Kiểm tra bao bì"],
      source: "supplier",
      recipeId: "",
      outputQuantity: 0,
      consumes: [],
    }),
  );
  await run(
    buyer,
    command("createPurchase", "lot-po", 0, {
      name: "Đơn mua lô",
      supplierId: "supplier",
      eta: 0,
      notes: "",
      lines: [{ skuId: "sku", quantity: 3, unitCostVnd: 100 }],
    }),
  );
  await run(
    buyer,
    command("purchaseState", "lot-po", 1, { status: "sent", reason: "" }),
  );
  await run(
    buyer,
    command("receivePurchase", "lot-po", 2, {
      line: 0,
      locationId: "loc",
      bin: "A1",
      lotId: "lot",
      quantity: 3,
    }),
  );
  const lotBalance = "sku_loc_A1_lot";
  const lotRows = await api.listCommerceRecords.run(
    request(owner, { kind: "balances", id: lotBalance }),
  );
  expect(lotRows.rows[0]).toMatchObject({ available: 0, quarantined: 3 });
  const sale = command("createSale", "lot-sale", 0, {
    name: "Bán lô",
    contactId: "contact",
    channel: "retail",
    lines: [{ balanceId: lotBalance, quantity: 2, unitPriceVnd: 1000 }],
  });
  await expect(run(owner, sale)).rejects.toMatchObject({
    code: "failed-precondition",
  });
  await expect(
    run(
      owner,
      command("lotDecision", "lot", 1, {
        status: "released",
        reason: "Chưa kiểm tra",
        completedChecks: [],
      }),
    ),
  ).rejects.toMatchObject({ code: "failed-precondition" });
  await run(
    owner,
    command("lotDecision", "lot", 1, {
      status: "released",
      reason: "Đã kiểm tra",
      completedChecks: ["Kiểm tra bao bì"],
    }),
  );
  await run(owner, sale);
  expect(await read("commerceStockBalances", lotBalance)).toMatchObject({
    onHand: 3,
    reserved: 2,
  });
  await run(
    warehouse,
    command("lotDecision", "lot", 2, {
      status: "held",
      reason: "Cách ly lại",
      completedChecks: [],
    }),
  );
  await run(
    warehouse,
    command("saleState", "lot-sale", 1, { status: "cancelled" }),
  );
  expect(await read("commerceStockBalances", lotBalance)).toMatchObject({
    onHand: 3,
    reserved: 0,
  });
  const linked = await api.listCommerceRecords.run(
    request(owner, { kind: "balances", relation: "lotId", value: "lot" }),
  );
  expect(linked.rows).toHaveLength(1);
  expect(linked.rows[0]).toMatchObject({ available: 0, quarantined: 3 });
  await run(
    warehouse,
    command("createCount", "stale-count", 0, {
      name: "Kiểm kê lại",
      locationId: "loc",
      balanceIds: [key],
      assigneeId: warehouse,
    }),
  );
  await run(
    warehouse,
    command("recordCount", "stale-count", 1, {
      actual: [{ balanceId: key, quantity: 6 }],
    }),
  );
  await run(
    warehouse,
    command("createTransfer", "stale-transfer", 0, {
      name: "Chuyển khi đang đếm",
      sourceBalanceId: key,
      destinationLocationId: "dest",
      destinationBin: "B1",
      quantity: 1,
    }),
  );
  await run(
    warehouse,
    command("transferState", "stale-transfer", 1, { status: "dispatched" }),
  );
  await expect(
    run(
      owner,
      command("completeCount", "stale-count", 2, { reason: "Sai ảnh chụp" }),
    ),
  ).rejects.toMatchObject({ code: "failed-precondition" });
  await run(
    owner,
    command("cancelCount", "stale-count", 2, {
      reason: "Lập phiếu mới theo số dư hiện tại",
    }),
  );
  expect(await read("commerceStockCounts", "stale-count")).toMatchObject({
    status: "cancelled",
  });
  const report = await api.commerceReports.run(
    request(owner, { from: Date.now() - 86400000, to: Date.now() + 1000 }),
  );
  expect(report.sales).toMatchObject({
    orders: 2,
    reconciledVnd: 6000,
    refundedVnd: 1000,
    delivered: 1,
  });
  expect(report.sales.daily.reduce((sum, day) => sum + day.orders, 0)).toBe(2);
  expect(
    report.sales.daily.reduce((sum, day) => sum + day.reconciledVnd, 0),
  ).toBe(6000);
  expect(
    report.sales.daily.reduce((sum, day) => sum + day.refundedVnd, 0),
  ).toBe(1000);
  expect(
    report.sales.statuses.reduce((sum, status) => sum + status.orders, 0),
  ).toBe(2);
  expect(report.stock[0].quarantined).toBe(3);
  expect(report.countAccuracy).toBe(0);
  for (const [uid, role] of [
    ["editor", "CONTENT_EDITOR"],
    ["manager", "OPERATIONS_MANAGER"],
  ])
    await db.doc(`staffAccess/${uid}`).set({ active: true, roles: [role] });
  await expect(
    api.listCommerceRecords.run(request("editor", { kind: "contacts" })),
  ).rejects.toMatchObject({ code: "permission-denied" });
  expect(
    (
      await api.listCommerceRecords.run(
        request("manager", {
          kind: "contacts",
          relation: "segment",
          value: "shopper",
          search: "Khách",
        }),
      )
    ).rows,
  ).toHaveLength(1);
  await db.doc(`staffAccess/${buyer}`).update({ active: false });
  await expect(
    api.listCommerceRecords.run(request(buyer, { kind: "purchaseOrders" })),
  ).rejects.toMatchObject({ code: "permission-denied" });
  await db.doc(`users/${support}`).set({ locked: true });
  await expect(
    api.listCommerceRecords.run(request(support, { kind: "contacts" })),
  ).rejects.toMatchObject({ code: "permission-denied" });
  const cancellation = command("createSale", "paid-cancel", 0, {
    name: "Đơn hủy sau đối soát",
    contactId: "contact",
    channel: "retail",
    lines: [{ balanceId: key, quantity: 1, unitPriceVnd: 1500 }],
  });
  await run(owner, cancellation);
  await run(
    finance,
    command("confirmSalePayment", "paid-cancel", 1, {
      amount: 1500,
      reference: "REF-3",
      evidence: "Bank confirmation",
    }),
  );
  await expect(
    run(
      warehouse,
      command("saleState", "paid-cancel", 2, { status: "cancelled" }),
    ),
  ).rejects.toMatchObject({ code: "failed-precondition" });
  await run(
    finance,
    command("recordSaleCancellationRefund", "paid-cancel", 2, {
      amount: 1500,
      reference: "REF-4",
      evidence: "Bank refund confirmation",
    }),
  );
  await run(
    warehouse,
    command("saleState", "paid-cancel", 3, { status: "cancelled" }),
  );
  expect(await read("commerceStockSales", "paid-cancel")).toMatchObject({
    status: "cancelled",
    paymentStatus: "refunded",
    refundedVnd: 1500,
  });
  expect(await read("commerceStockBalances", key)).toMatchObject({
    reserved: 0,
  });
  await master("skus", "raw", {
    name: "Vật tư",
    code: "RAW",
    unit: "cái",
    category: "Vật tư",
    productId: "",
    variant: "",
    supplierId: "supplier",
    reorderLevel: 1,
    reorderQuantity: 5,
  });
  await run(
    owner,
    command("openingBalance", "raw-opening", 0, {
      skuId: "raw",
      locationId: "loc",
      bin: "A3",
      lotId: "",
      quantity: 8,
      reason: "Kiểm đếm vật tư",
    }),
  );
  await master("recipes", "recipe", {
    name: "Công thức thử",
    skuId: "sku",
    components: [{ skuId: "raw", quantity: 2 }],
  });
  const recipeRows = await api.listCommerceRecords.run(
    request(owner, {
      kind: "recipes",
      relation: "componentSkuIds",
      value: "raw",
    }),
  );
  expect(recipeRows.rows).toHaveLength(1);
  await run(
    owner,
    command("createLot", "produced", 0, {
      name: "Lô sản xuất",
      skuId: "sku",
      locationId: "loc",
      bin: "A4",
      manufacturedAt: 0,
      expiresAt: 0,
      qaChecklist: ["Đo kiểm"],
      source: "production",
      recipeId: "recipe",
      outputQuantity: 3,
      consumes: [{ balanceId: "raw_loc_A3_-", quantity: 6 }],
    }),
  );
  expect(await read("commerceStockBalances", "raw_loc_A3_-")).toMatchObject({
    onHand: 2,
  });
  expect(
    (
      await api.listCommerceRecords.run(
        request(owner, { kind: "balances", id: "sku_loc_A4_produced" }),
      )
    ).rows[0],
  ).toMatchObject({ onHand: 3, available: 0, quarantined: 3 });
  const movement = await db.collection("commerceStockMovements").get();
  expect(movement.size).toBeGreaterThan(6);
});

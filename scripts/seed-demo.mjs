import { assertDemoEnvironment } from "./demo-guard.mjs";
import process from "node:process";
import console from "node:console";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
const mode = process.argv[2] ?? "seed";
if (!["seed", "reset", "check", "backfill", "backfill-apply"].includes(mode))
  throw Error("Choose seed/reset/check/backfill/backfill-apply");
assertDemoEnvironment(process.env, {
  allowShared: mode === "seed" || mode === "check",
});
initializeApp({ projectId: "demo-satsunicgo" });
const db = getFirestore(),
  auth = getAuth(),
  now = Date.now();
const namespace = "e2e005";
const fixture = { fixtureNamespace: namespace };
const profiles = [
  ["customer-a", [], "Nguyễn An"],
  ["customer-b", [], "Trần Bình"],
  ["owner", ["OWNER"], "Chủ vận hành"],
  ["manager", ["OPERATIONS_MANAGER"], "Quản lý vận hành"],
  ["buyer", ["BUYER"], "Nhân viên mua hàng"],
  ["warehouse", ["WAREHOUSE"], "Nhân viên kho"],
  ["finance", ["FINANCE"], "Nhân viên tài chính"],
  ["support", ["SUPPORT"], "Nhân viên hỗ trợ"],
  ["editor", ["CONTENT_EDITOR"], "Biên tập viên"],
  ["revoked", ["SUPPORT"], "Nhân viên đã thu hồi"],
  ["locked", ["SUPPORT"], "Tài khoản đã khóa"],
];
const normalize = (v) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
if (mode === "reset") {
  // Delete fixture-marked documents only, in bounded batches. No database-wide reset.
  const kinds = [
    "users",
    "staffAccess",
    "crmCustomers",
    "orders",
    "supportTickets",
    "membershipSubscriptions",
    "products",
    "posts",
    "outboxJobs",
    "transferReviews",
    "paymentExceptions",
    "packages",
    "customerShipments",
    "auditEvents",
    "settings",
    "membershipPlans",
    "commerceSkus",
    "commerceLocations",
    "commerceStockBalances",
    "commerceStockMovements",
    "commerceLots",
    "commerceSuppliers",
    "commerceMaterials",
    "commercePurchaseOrders",
    "commerceContacts",
    "commerceTransfers",
    "commerceStockCounts",
    "commerceSettings",
  ];
  for (const kind of kinds) {
    let rows;
    do {
      rows = await db
        .collection(kind)
        .where("fixtureNamespace", "==", namespace)
        .limit(100)
        .get();
      const batch = db.batch();
      rows.docs.forEach((d) => batch.delete(d.ref));
      if (rows.size) await batch.commit();
    } while (rows.size === 100);
  }
  for (const [suffix] of profiles) {
    try {
      await auth.deleteUser(`${namespace}-${suffix}`);
    } catch (e) {
      if (e.code !== "auth/user-not-found") throw e;
    }
  }
  console.log(
    "Removed only e2e005 fixture documents and identities. Command-created records are preserved.",
  );
} else if (mode.startsWith("backfill")) {
  let after = process.env.DEMO_BACKFILL_AFTER || null,
    count = 0;
  do {
    let query = db.collection("users").orderBy("__name__").limit(100);
    if (after) query = query.startAfter(after);
    const rows = await query.get();
    const batch = db.batch();
    let changed = 0;
    for (const user of rows.docs) {
      const name = normalize(user.data().displayName || "");
      if (user.data().searchName !== name) {
        changed++;
        if (mode === "backfill-apply")
          batch.update(user.ref, { searchName: name });
      }
    }
    if (mode === "backfill-apply" && changed) await batch.commit();
    count += changed;
    after = rows.docs.at(-1)?.id ?? null;
    // Cursor logged is a synthetic emulator ID, never production/customer data.
    console.log(
      JSON.stringify({ mode, page: rows.size, changed, resumeAfter: after }),
    );
    if (rows.size < 100) break;
  } while (after);
  console.log(`${mode}: ${count} names need normalization`);
} else if (mode === "check") {
  const ids = [
    "settings/pricing",
    "settings/ai",
    "settings/email",
    `users/${namespace}-customer-a`,
    `staffAccess/${namespace}-owner`,
    `commerceSkus/${namespace}-commerce-sku`,
    `commerceLocations/${namespace}-commerce-warehouse`,
    `commerceLots/${namespace}-commerce-lot`,
    `commercePurchaseOrders/${namespace}-commerce-po`,
    `commerceContacts/${namespace}-commerce-contact`,
  ];
  const rows = await db.getAll(...ids.map((id) => db.doc(id)));
  console.log(
    JSON.stringify({
      environment: "demo-satsunicgo",
      required: rows.map((r, i) => ({ path: ids[i], present: r.exists })),
      liveTransactions: false,
    }),
  );
  if (rows.some((r) => !r.exists)) process.exitCode = 1;
} else {
  const writes = [];
  function add(path, data) {
    writes.push([path, { ...data, ...fixture }]);
  }
  for (const [suffix, roles, displayName] of profiles) {
    const uid = `${namespace}-${suffix}`,
      email = `${suffix}@satsunicgo.example.invalid`;
    try {
      await auth.getUser(uid);
    } catch (e) {
      if (e.code !== "auth/user-not-found") throw e;
      await auth.createUser({
        uid,
        email,
        password: "Demo-only-e2e005!",
        displayName,
        emailVerified: true,
      });
    }
    const identity = await auth.getUser(uid);
    if (
      !identity.providerData.some(
        (provider) => provider.providerId === "google.com",
      )
    ) {
      await auth.updateUser(uid, {
        providerToLink: { providerId: "google.com", uid, email, displayName },
      });
    }
    add(`users/${uid}`, {
      ownerId: uid,
      displayName,
      searchName: normalize(displayName),
      businessName: "",
      marketingConsent: false,
      version: 1,
      createdAt: now,
      locked: suffix === "locked",
    });
    if (roles.length)
      add(`staffAccess/${uid}`, {
        active: suffix !== "revoked",
        locked: suffix === "locked",
        roles,
        orderIds: ["e2e005-purchasing"],
        version: 1,
      });
  }
  const customer = "e2e005-customer-a";
  add(`crmCustomers/${customer}`, {
    tags: ["Cần theo dõi"],
    notes: "Ghi chú thử nghiệm riêng cho nhân viên",
    assigneeId: "e2e005-support",
    followUpAt: now - 3600000,
    version: 1,
    changedAt: now,
  });
  add("crmCustomers/e2e005-customer-b", {
    tags: ["Khách mới"],
    notes: "Dữ liệu emulator",
    assigneeId: "e2e005-manager",
    followUpAt: now + 86400000,
    version: 1,
    changedAt: now,
  });
  const quote = {
    goods: 1700000,
    service: 100000,
    sourceCosts: 0,
    internationalShipping: 150000,
    destinationShipping: 50000,
    discount: 0,
    sourceCurrency: "USD",
    sourceMinor: 6800,
    fxNumerator: 250,
    fxDenominator: 1,
    termsVersion: "demo-v1",
    expiresAt: now + 86400000,
    verifiedProduct: "Sản phẩm thử nghiệm đã xác minh",
  };
  for (const [suffix, stage] of [
    ["requested", "REQUESTED"],
    ["quoted", "QUOTED"],
    ["purchasing", "PURCHASING"],
    ["received", "ORIGIN_RECEIVED"],
    ["packed", "PACKED"],
    ["ready", "READY_TO_SHIP"],
    ["transit", "IN_TRANSIT"],
  ]) {
    const id = `${namespace}-${suffix}`;
    const o = {
      id,
      ownerId: customer,
      market: "US",
      items: [
        {
          name: `Sản phẩm thử nghiệm · ${suffix}`,
          quantity: 2,
          variant: "Mẫu thử",
          url: "",
          condition: "new",
        },
      ],
      notes: "Dữ liệu giả lập chỉ dành cho emulator",
      stage,
      version: 1,
      createdAt: now - 86400000,
      collected: [
        "purchasing",
        "received",
        "packed",
        "ready",
        "transit",
      ].includes(suffix)
        ? 1000000
        : 0,
      refunded: 0,
    };
    if (suffix !== "requested") Object.assign(o, { quote, quoteVersion: 1 });
    if (
      ["purchasing", "received", "packed", "ready", "transit"].includes(suffix)
    )
      Object.assign(o, {
        acceptedAt: now - 3600000,
        acceptedQuoteVersion: 1,
        deposit: 1000000,
      });
    if (["received", "packed", "ready", "transit"].includes(suffix))
      Object.assign(o, {
        purchasedQuantity: 2,
        purchasedLines: [2],
        receivedQuantity: 2,
        receivedLines: [2],
      });
    if (["packed", "ready", "transit"].includes(suffix))
      Object.assign(o, {
        packedQuantity: 2,
        packingComplete: true,
        finalTotal: 2160000,
        finalApproved: suffix !== "packed",
      });
    if (["ready", "transit"].includes(suffix)) o.collected = 2160000;
    add(`orders/${id}`, o);
  }
  add("orders/e2e005-held", {
    id: "e2e005-held",
    ownerId: customer,
    market: "JP",
    items: [
      { name: "Hàng cần kiểm tra", quantity: 1, variant: "Mẫu thử", url: "" },
    ],
    notes: "",
    stage: "REQUESTED",
    hold: "Chờ kiểm tra điều kiện vận chuyển",
    collected: 0,
    refunded: 0,
    version: 1,
    createdAt: now,
  });
  add("supportTickets/e2e005-ticket", {
    ownerId: customer,
    subject: "Hỏi về lịch nhận hàng",
    message: "Hội thoại thử nghiệm",
    status: "open",
    version: 1,
    createdAt: now,
  });
  add("supportTickets/e2e005-ticket-b", {
    ownerId: "e2e005-customer-b",
    subject: "Hội thoại riêng của khách B",
    message: "Không hiển thị cho khách A",
    status: "open",
    version: 1,
    createdAt: now,
  });
  add("membershipSubscriptions/e2e005-customer-a", {
    ownerId: customer,
    planId: "e2e005-plus",
    planSnapshot: {
      name: "PLUS",
      periodDays: 30,
      price: 100000,
      serviceDiscountBps: 500,
      discountCap: 50000,
    },
    startsAt: now - 86400000,
    state: "active",
    endsAt: now + 7 * 86400000,
    serviceDiscountBps: 500,
    discountCap: 50000,
    version: 1,
  });
  add("membershipPlans/e2e005-plus", {
    name: "PLUS",
    status: "published",
    price: 100000,
    periodDays: 30,
    serviceDiscountBps: 500,
    discountCap: 50000,
    version: 1,
    minimumService: 0,
    createdAt: now,
  });
  add("products/e2e005-product", {
    title: "Sản phẩm thử nghiệm",
    slug: "san-pham-thu-nghiem",
    body: "Nội dung giả lập chỉ dành cho emulator. Giá và tồn kho cần được nhân viên kiểm tra.",
    status: "published",
    market: "US",
    version: 1,
    createdAt: now,
  });
  add("posts/e2e005-post", {
    title: "Bài viết thử nghiệm",
    slug: "bai-viet-thu-nghiem",
    body: "Nội dung dùng để kiểm tra bản nháp và xuất bản trong emulator.",
    status: "draft",
    version: 1,
    createdAt: now,
  });
  add("transferReviews/e2e005-transfer", {
    orderId: "e2e005-purchasing",
    ownerId: customer,
    amount: 500000,
    reference: "DEMO-ONLY-TRANSFER",
    status: "pending",
    createdAt: now,
  });
  add("paymentExceptions/e2e005-exception", {
    orderId: "e2e005-purchasing",
    ownerId: customer,
    amount: 100000,
    reason: "fixture-mismatch",
    state: "open",
    createdAt: now,
  });
  for (const [suffix, state, emailState] of [
    ["pending", "queued", "not_queued"],
    ["unknown", "inAppDelivered", "unknown"],
  ])
    add(`outboxJobs/e2e005-${suffix}`, {
      ownerId: customer,
      orderId: "e2e005-requested",
      action: "submitRequest",
      state,
      emailState,
      createdAt: now,
    });
  add("auditEvents/e2e005-seed", {
    actor: "demo-seed",
    action: "seedDemo",
    resourceId: namespace,
    createdAt: now,
  });
  add("settings/pricing", {
    approved: true,
    termsVersion: "demo-v1",
    rates: {
      USD: { numerator: 250, denominator: 1 },
      JPY: { numerator: 1, denominator: 1 },
      KRW: { numerator: 1, denominator: 1 },
    },
    effectiveFrom: now - 86400000,
    expiresAt: now + 86400000,
  });
  add("settings/ai", { enabled: false });
  add("settings/email", { enabled: false });
  // Optional physical inventory is deliberately independent from published products and buying-assistance orders.
  const commerce = (kind, id, fields) =>
    add(`commerce${kind}/${id}`, {
      ...fields,
      version: 1,
      createdAt: now,
      updatedAt: now,
      changedBy: `${namespace}-owner`,
      searchName: String(fields.name ?? id)
        .normalize("NFC")
        .trim()
        .toLocaleLowerCase("vi-VN"),
    });
  const supplierId = `${namespace}-commerce-supplier`,
    locationId = `${namespace}-commerce-warehouse`,
    destination = `${namespace}-commerce-hub`,
    skuId = `${namespace}-commerce-sku`,
    kitId = `${namespace}-commerce-kit`,
    lotId = `${namespace}-commerce-lot`;
  commerce("Suppliers", supplierId, {
    name: "Nhà cung cấp demo · Bao bì Bắc Nam",
    contact: "Liên hệ thử nghiệm",
    email: "supplier-demo@example.invalid",
    phone: "",
    leadDays: 3,
    favorite: true,
    notes: "Chỉ dùng trong môi trường demo.",
  });
  commerce("Locations", locationId, {
    name: "Kho demo · Tiếp nhận",
    code: "DG-KHO-01",
    address: "Vị trí thử nghiệm",
    capacity: 0,
  });
  commerce("Locations", destination, {
    name: "Kho demo · Phân phối",
    code: "DG-KHO-02",
    address: "Vị trí thử nghiệm",
    capacity: 0,
  });
  commerce("Skus", skuId, {
    name: "Hộp đóng gói demo",
    code: "DG-HOP-01",
    unit: "cái",
    category: "Vật tư đóng gói",
    productId: "",
    variant: "",
    reorderLevel: 8,
    supplierId,
    reorderQuantity: 20,
  });
  commerce("Skus", kitId, {
    name: "Bộ đóng gói demo",
    code: "DG-BO-01",
    unit: "bộ",
    category: "Vật tư đóng gói",
    productId: "",
    variant: "",
    reorderLevel: 12,
    supplierId,
    reorderQuantity: 24,
  });
  commerce("Materials", `${namespace}-commerce-material`, {
    name: "Hộp đóng gói demo",
    skuId,
    supplierId,
    costVnd: 12000,
    unit: "cái",
  });
  commerce("Lots", lotId, {
    name: "Lô demo · Chờ kiểm tra",
    skuId: kitId,
    locationId,
    bin: "A2",
    manufacturedAt: now,
    expiresAt: now + 30 * 86400000,
    qaChecklist: ["Kiểm tra quy cách bao bì", "Kiểm tra số lượng thực tế"],
    source: "supplier",
    recipeId: "",
    outputQuantity: 0,
    consumes: [],
    completedChecks: [],
    status: "in-qa",
  });
  const opening = (sku, bin, lot, quantity, name) => {
    const balanceId = `${sku}_${locationId}_${bin}_${lot || "-"}`;
    const identity = { skuId: sku, locationId, bin, lotId: lot };
    commerce("StockBalances", balanceId, {
      name,
      ...identity,
      onHand: quantity,
      reserved: 0,
    });
    commerce("StockMovements", `${namespace}-opening-${bin}`, {
      name: "Số dư đầu kỳ thử nghiệm",
      ...identity,
      balanceId,
      onHandDelta: quantity,
      reservedDelta: 0,
      beforeOnHand: 0,
      afterOnHand: quantity,
      beforeReserved: 0,
      afterReserved: 0,
      operationId: `${namespace}-demo-opening-${bin}`,
      actor: `${namespace}-owner`,
    });
    return balanceId;
  };
  const sourceBalanceId = opening(skuId, "A1", "", 24, "Hộp đóng gói demo");
  opening(kitId, "A2", lotId, 8, "Bộ đóng gói demo");
  commerce("Contacts", `${namespace}-commerce-contact`, {
    name: "Cửa hàng thử nghiệm",
    segment: "business",
    email: "stockist-demo@example.invalid",
    phone: "",
    linkedUserId: "",
    notes: "Khách hàng demo do nhân viên quản lý.",
    tags: ["Demo"],
  });
  commerce("PurchaseOrders", `${namespace}-commerce-po`, {
    name: "Đơn bổ sung bộ đóng gói demo",
    supplierId,
    eta: now + 3 * 86400000,
    notes: "Bản nháp để kiểm tra quy trình nhập kho.",
    status: "draft",
    lines: [{ skuId: kitId, quantity: 24, unitCostVnd: 25000, received: 0 }],
    receipts: [],
  });
  commerce("Transfers", `${namespace}-commerce-transfer`, {
    name: "Chuyển hộp thử nghiệm đến kho phân phối",
    sourceBalanceId,
    destinationLocationId: destination,
    destinationBin: "B1",
    quantity: 4,
    identity: { skuId, locationId, bin: "A1", lotId: "" },
    status: "planned",
  });
  commerce("StockCounts", `${namespace}-commerce-count`, {
    name: "Kiểm kê hộp demo",
    locationId,
    balanceIds: [sourceBalanceId],
    assigneeId: `${namespace}-warehouse`,
    lines: [
      {
        balanceId: sourceBalanceId,
        expected: 24,
        balanceVersion: 1,
        actual: null,
      },
    ],
    status: "scheduled",
    snapshotAt: now,
  });
  commerce("Settings", "company", {
    name: "Cấu hình kho demo",
    timezone: "Asia/Ho_Chi_Minh",
    currency: "VND",
    expiryAlertDays: 14,
    revenueGoalVnd: 0,
  });
  for (let offset = 0; offset < writes.length; offset += 100) {
    const batch = db.batch();
    // Only recreate missing demo documents; repeated seeding preserves interactive changes.
    const page = writes.slice(offset, offset + 100),
      snapshots = await db.getAll(...page.map(([id]) => db.doc(id)));
    page.forEach(([id, data], i) => {
      if (!snapshots[i].exists) batch.create(db.doc(id), data);
    });
    await batch.commit();
  }
  console.log(
    `Demo seed ready: ${writes.length} fixture definitions. Existing data preserved. Login profiles documented in LOCAL_RUNBOOK.md.`,
  );
}
await db.terminate();

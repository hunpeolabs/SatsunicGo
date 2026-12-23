import { commerceSalesSeries } from "../../packages/domain/commerce-reporting";
import { createHash } from "node:crypto";
import {
  getFirestore,
  FieldPath,
  type DocumentData,
  type Transaction,
} from "firebase-admin/firestore";
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";
import { z } from "zod";
import {
  requireVerifiedGoogle,
  isStringRoleArray,
  recentMfa,
} from "./auth/guards";
import {
  adjustStock,
  availableStock,
  balanceKey,
  canTransition,
  collectionNames,
  commerceCommandSchema,
  commerceId,
  commerceReadRoles,
  commerceWriteRoles,
  financeRoles,
  lotSellable,
  masterSchemas,
  purchaseTransitions,
  saleTransitions,
  stockBalance,
  stockIdentity,
  stockKey,
  transferTransitions,
  uniqueKeys,
  type CommerceKind,
  type StockIdentity,
  type StockBalance,
  type CommerceCommand,
} from "../../packages/domain/commerce";
import { safeMoney } from "../../packages/domain";

const options = {
  region: "asia-southeast1",
  maxInstances: 3,
  concurrency: 12,
  enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true",
};
const kindSchema = z.enum(
  Object.keys(collectionNames) as [CommerceKind, ...CommerceKind[]],
);
const recordId = commerceId.or(balanceKey);
const readSchema = z
  .object({
    kind: kindSchema,
    id: recordId.optional(),
    after: recordId.optional(),
    search: z.string().trim().max(160).default(""),
    nameAfter: z.string().max(160).optional(),
    relation: z.string().max(40).optional(),
    value: z.string().max(400).optional(),
  })
  .strict();
const normalized = (value: string) =>
  value.trim().normalize("NFC").toLocaleLowerCase("vi-VN");
function requireCondition(value: unknown, message: string): asserts value {
  if (!value) throw new HttpsError("failed-precondition", message);
}
function invalid(message: string): never {
  throw new HttpsError("invalid-argument", message);
}
function allowed(roles: string[], grants: readonly string[]) {
  if (!grants.some((role) => roles.includes(role)))
    throw new HttpsError(
      "permission-denied",
      "Bạn không có quyền thực hiện công việc này.",
    );
}
async function authorize(tx: Transaction, uid: string) {
  const db = getFirestore();
  const [access, profile] = await Promise.all([
    tx.get(db.doc(`staffAccess/${uid}`)),
    tx.get(db.doc(`users/${uid}`)),
  ]);
  const staff = access.data();
  if (
    staff?.active !== true ||
    staff.locked ||
    profile.data()?.locked ||
    !isStringRoleArray(staff.roles)
  )
    throw new HttpsError("permission-denied", "Cần quyền nhân viên.");
  return staff.roles;
}
function doc(kind: CommerceKind, id: string) {
  return getFirestore().collection(collectionNames[kind]).doc(id);
}
function project(
  kind: CommerceKind,
  id: string,
  data: DocumentData,
  roles: string[],
) {
  // Acquisition cost, payment references and contact details have narrower audiences.
  const row: DocumentData = { ...data, id };
  if (
    kind === "sales" &&
    !roles.some((role) =>
      ["OWNER", "FINANCE", "OPERATIONS_MANAGER"].includes(role),
    )
  ) {
    delete row.payment;
    delete row.totalVnd;
    delete row.refundedVnd;
    delete row.cancellationRefund;
    row.lines = row.lines.map((line: DocumentData) => ({
      balanceId: line.balanceId,
      quantity: line.quantity,
    }));
  }
  if (kind === "reservations") delete row.unitPriceVnd;
  if (
    kind === "returns" &&
    !roles.some((role) =>
      ["OWNER", "FINANCE", "OPERATIONS_MANAGER"].includes(role),
    )
  )
    delete row.refund;
  if (
    kind === "materials" &&
    !roles.some((role) =>
      ["OWNER", "OPERATIONS_MANAGER", "BUYER"].includes(role),
    )
  )
    delete row.costVnd;
  return row;
}
export const listCommerceRecords = onCall(options, async (req) => {
  const uid = requireVerifiedGoogle(req.auth),
    p = readSchema.safeParse(req.data);
  if (!p.success) invalid("Bộ lọc không hợp lệ.");
  const { kind, id, after, search, nameAfter, relation, value } = p.data;
  const relations: Partial<Record<CommerceKind, readonly string[]>> = {
    skus: ["productId", "supplierId"],
    balances: ["skuId", "locationId", "lotId"],
    lots: ["skuId", "locationId"],
    movements: ["skuId", "locationId", "lotId", "balanceId"],
    recipes: ["skuId", "componentSkuIds"],
    materials: ["supplierId", "skuId"],
    purchaseOrders: ["supplierId"],
    transfers: ["sourceBalanceId", "destinationLocationId"],
    counts: ["locationId"],
    sales: ["contactId"],
    returns: ["saleId"],
    contacts: ["segment"],
  };
  if (
    relation &&
    (!value ||
      !relations[kind]?.includes(relation) ||
      id ||
      (search && !(kind === "contacts" && relation === "segment")))
  )
    invalid("Liên kết hồ sơ không hợp lệ.");
  if (value && !relation) invalid("Liên kết hồ sơ không hợp lệ.");
  if ((id && (after || search)) || (search && after && nameAfter === undefined))
    invalid("Bộ lọc không hợp lệ.");
  return getFirestore().runTransaction(async (tx) => {
    const roles = await authorize(tx, uid);
    allowed(roles, commerceReadRoles[kind]);
    async function row(snapshot: FirebaseFirestore.DocumentSnapshot) {
      const result = project(kind, snapshot.id, snapshot.data()!, roles);
      if (kind === "balances") {
        const lot = result.lotId
          ? (await tx.get(doc("lots", result.lotId))).data()
          : undefined;
        const sellable =
          !result.lotId ||
          lotSellable(
            lot as { status: string; expiresAt: number } | undefined,
            Date.now(),
          );
        result.available = availableStock(result as StockBalance, sellable);
        result.quarantined = sellable ? 0 : result.onHand;
      }
      if (kind === "suppliers" && id) {
        const history = await tx.get(
          getFirestore()
            .collection(collectionNames.purchaseOrders)
            .where("supplierId", "==", snapshot.id)
            .limit(101),
        );
        const orders = history.docs.slice(0, 100).map((row) => row.data());
        const received = orders.filter((order) => order.status === "received");
        const measured = received.filter(
          (order) => order.eta > 0 && order.receipts?.at(-1)?.at,
        );
        result.purchaseStats = {
          sampleRecords: orders.length,
          receivedOrders: received.length,
          measured: measured.length,
          onTime: measured.filter(
            (order) => order.receipts.at(-1).at <= order.eta,
          ).length,
          truncated: history.size > 100,
        };
      }
      return result;
    }
    if (id) {
      const snapshot = await tx.get(doc(kind, id));
      return { rows: snapshot.exists ? [await row(snapshot)] : [], next: null };
    }
    const name = normalized(search);
    let query: FirebaseFirestore.Query = getFirestore().collection(
      collectionNames[kind],
    );
    if (relation)
      query = query.where(
        relation,
        relation === "componentSkuIds" ? "array-contains" : "==",
        value,
      );
    if (name)
      query = query
        .where("searchName", ">=", name)
        .where("searchName", "<=", `${name}\uf8ff`)
        .orderBy("searchName");
    query = query.orderBy(FieldPath.documentId()).limit(31);
    if (after)
      query = name
        ? query.startAfter(nameAfter, after)
        : query.startAfter(after);
    const page = await tx.get(query),
      records = page.docs.slice(0, 30),
      last = records.at(-1);
    return {
      rows: await Promise.all(records.map(row)),
      next:
        page.size > 30 && last
          ? {
              after: last.id,
              ...(name ? { nameAfter: last.data().searchName } : {}),
            }
          : null,
    };
  });
});

// Stage writes until every dependency has been read; Firestore transactions can then retry safely.
class CommerceTransaction {
  private writes = new Map<
    string,
    { kind: CommerceKind; id: string; data: DocumentData }
  >();
  private cache = new Map<string, DocumentData | undefined>();
  private movementCount = 0;
  private keys: {
    ref: FirebaseFirestore.DocumentReference;
    data: DocumentData;
  }[] = [];
  reserveKey(ref: FirebaseFirestore.DocumentReference, data: DocumentData) {
    this.keys.push({ ref, data });
  }
  constructor(
    readonly tx: Transaction,
    readonly uid: string,
    readonly operationId: string,
    readonly now: number,
  ) {}
  async get(kind: CommerceKind, id: string) {
    const path = `${kind}/${id}`;
    if (this.writes.has(path)) return this.writes.get(path)!.data;
    if (!this.cache.has(path))
      this.cache.set(path, (await this.tx.get(doc(kind, id))).data());
    return this.cache.get(path);
  }
  async require(kind: CommerceKind, id: string) {
    const data = await this.get(kind, id);
    if (!data)
      throw new HttpsError("not-found", "Không tìm thấy hồ sơ liên quan.");
    return data;
  }
  put(
    kind: CommerceKind,
    id: string,
    data: DocumentData,
    previous?: DocumentData,
  ) {
    this.writes.set(`${kind}/${id}`, {
      kind,
      id,
      data: {
        ...data,
        version: (previous?.version ?? 0) + 1,
        createdAt: previous?.createdAt ?? this.now,
        updatedAt: this.now,
        changedBy: this.uid,
        searchName: normalized(String(data.name ?? id)).slice(0, 160),
      },
    });
  }
  async checkTarget(kind: CommerceKind, id: string, version: number) {
    const previous = await this.get(kind, id);
    if ((previous?.version ?? 0) !== version)
      throw new HttpsError(
        "aborted",
        "Hồ sơ đã thay đổi. Tải lại dữ liệu trước khi tiếp tục.",
      );
    return previous;
  }
  async identity(identity: StockIdentity) {
    await Promise.all([
      this.require("skus", identity.skuId),
      this.require("locations", identity.locationId),
    ]);
    if (identity.lotId) {
      const lot = await this.require("lots", identity.lotId);
      requireCondition(
        lot.skuId === identity.skuId,
        "Lô hàng không thuộc mã hàng này.",
      );
    }
  }
  async sellable(identity: StockIdentity) {
    if (!identity.lotId) return true;
    return lotSellable(
      (await this.require("lots", identity.lotId)) as {
        status: string;
        expiresAt: number;
      },
      this.now,
    );
  }
  async balance(id: string) {
    const data = await this.require("balances", id);
    return stockBalance.parse({
      ...stockIdentity.parse({
        skuId: data.skuId,
        locationId: data.locationId,
        bin: data.bin,
        lotId: data.lotId,
      }),
      onHand: data.onHand,
      reserved: data.reserved,
      version: data.version,
    });
  }
  async changeStock(
    identity: StockIdentity,
    onHand: number,
    reserved: number,
    reason: string,
  ) {
    const id = stockKey(identity),
      previous = await this.get("balances", id);
    await this.identity(identity);
    const current: StockBalance = previous
      ? await this.balance(id)
      : { ...identity, onHand: 0, reserved: 0, version: 1 };
    let next: StockBalance;
    try {
      next = adjustStock(current, onHand, reserved);
    } catch {
      throw new HttpsError(
        "failed-precondition",
        "Số lượng tồn hoặc giữ chỗ không đủ.",
      );
    }
    const { version: _version, ...fields } = next;
    this.put(
      "balances",
      id,
      { ...fields, name: (await this.require("skus", identity.skuId)).name },
      previous,
    );
    this.put("movements", `${this.operationId}-${++this.movementCount}`, {
      name: reason,
      balanceId: id,
      ...identity,
      onHandDelta: onHand,
      reservedDelta: reserved,
      beforeOnHand: current.onHand,
      afterOnHand: next.onHand,
      beforeReserved: current.reserved,
      afterReserved: next.reserved,
      operationId: this.operationId,
      actor: this.uid,
    });
  }
  flush() {
    for (const { kind, id, data } of this.writes.values())
      this.tx.set(doc(kind, id), data);
    for (const { ref, data } of this.keys) this.tx.set(ref, data);
  }
}
function identityOf(balance: StockBalance): StockIdentity {
  return {
    skuId: balance.skuId,
    locationId: balance.locationId,
    bin: balance.bin,
    lotId: balance.lotId,
  };
}
function transition(
  current: string,
  next: string,
  rules: Record<string, readonly string[]>,
) {
  requireCondition(
    canTransition(current, next, rules),
    "Hồ sơ không ở trạng thái phù hợp với thao tác này.",
  );
}
function createOnly(previous: DocumentData | undefined) {
  requireCondition(!previous, "Mã hồ sơ đã tồn tại.");
}
const actionKinds: Record<
  Exclude<CommerceCommand["action"], "saveMaster">,
  CommerceKind
> = {
  openingBalance: "balances",
  createLot: "lots",
  lotDecision: "lots",
  createPurchase: "purchaseOrders",
  purchaseState: "purchaseOrders",
  receivePurchase: "purchaseOrders",
  createTransfer: "transfers",
  transferState: "transfers",
  createCount: "counts",
  recordCount: "counts",
  completeCount: "counts",
  cancelCount: "counts",
  createSale: "sales",
  saleState: "sales",
  confirmSalePayment: "sales",
  recordSaleCancellationRefund: "sales",
  createReturn: "returns",
  inspectReturn: "returns",
  recordStockRefund: "returns",
};
async function applyCommand(
  ctx: CommerceTransaction,
  d: CommerceCommand,
  kind: CommerceKind,
  roles: string[],
) {
  const p = d.payload,
    id = d.id;
  if (d.action === "openingBalance") {
    requireCondition(
      d.expectedVersion === 0,
      "Số dư đầu kỳ chỉ được nhập một lần.",
    );
    const { quantity, reason, ...identity } = d.payload;
    createOnly(await ctx.get("balances", stockKey(identity)));
    await ctx.changeStock(identity, quantity, 0, `Số dư đầu kỳ: ${reason}`);
    return stockKey(identity);
  }
  const previous = await ctx.checkTarget(kind, id, d.expectedVersion);
  if (d.action === "saveMaster") {
    const parsed = masterSchemas[d.kind].safeParse(p);
    if (!parsed.success) invalid("Thông tin hồ sơ không hợp lệ.");
    const value = parsed.data;
    if (d.kind === "settings")
      requireCondition(
        id === "company",
        "Chỉ có một cấu hình vận hành của doanh nghiệp.",
      );
    if ("skuId" in value) await ctx.require("skus", value.skuId);
    if ("supplierId" in value && value.supplierId)
      await ctx.require("suppliers", value.supplierId);
    if ("productId" in value && value.productId)
      requireCondition(
        (await ctx.tx.get(getFirestore().doc(`products/${value.productId}`)))
          .exists,
        "Không tìm thấy sản phẩm danh mục.",
      );
    if ("linkedUserId" in value && value.linkedUserId)
      requireCondition(
        (await ctx.tx.get(getFirestore().doc(`users/${value.linkedUserId}`)))
          .exists,
        "Không tìm thấy tài khoản liên kết.",
      );
    if ("components" in value) {
      requireCondition(
        uniqueKeys(value.components, (line) => line.skuId) &&
          value.components.every((line) => line.skuId !== value.skuId),
        "Danh mục vật tư bị trùng hoặc tự tham chiếu.",
      );
      for (const line of value.components)
        await ctx.require("skus", line.skuId);
    }
    if ((d.kind === "skus" || d.kind === "locations") && "code" in value) {
      const key = createHash("sha256")
        .update(normalized(value.code))
        .digest("hex");
      const ref = getFirestore().doc(
        `idempotencyKeys/commerce-${d.kind}-code-${key}`,
      );
      const existing = await ctx.tx.get(ref);
      requireCondition(
        !existing.exists || existing.data()!.recordId === id,
        "Mã đã được sử dụng.",
      );
      ctx.reserveKey(ref, { recordId: id });
    }
    if (d.kind === "contacts") {
      const contact = masterSchemas.contacts.parse(value);
      for (const field of ["email", "linkedUserId"] as const)
        if (contact[field]) {
          const key = createHash("sha256")
            .update(normalized(contact[field]))
            .digest("hex");
          const duplicateRef = getFirestore().doc(
            `idempotencyKeys/commerce-contact-${field}-${key}`,
          );
          const duplicate = await ctx.tx.get(duplicateRef);
          requireCondition(
            !duplicate.exists || duplicate.data()!.contactId === id,
            "Đã có hồ sơ khách hàng với thông tin này.",
          );
          ctx.reserveKey(duplicateRef, { contactId: id });
        }
    }
    ctx.put(
      kind,
      id,
      {
        ...value,
        ...("components" in value
          ? { componentSkuIds: value.components.map((line) => line.skuId) }
          : {}),
      },
      previous,
    );
    return id;
  }
  switch (d.action) {
    case "createLot": {
      createOnly(previous);
      const data = d.payload;
      requireCondition(
        !data.expiresAt || data.expiresAt > data.manufacturedAt,
        "Hạn sử dụng phải sau ngày sản xuất.",
      );
      await Promise.all([
        ctx.require("skus", data.skuId),
        ctx.require("locations", data.locationId),
      ]);
      requireCondition(
        data.source === "production"
          ? data.outputQuantity > 0 && data.recipeId
          : data.outputQuantity === 0 &&
              !data.recipeId &&
              !data.consumes.length,
        "Thông tin nguồn gốc lô không hợp lệ.",
      );
      ctx.put(kind, id, { ...data, status: "in-qa", completedChecks: [] });
      if (data.source === "production") {
        const recipe = await ctx.require("recipes", data.recipeId);
        requireCondition(
          recipe.skuId === data.skuId &&
            uniqueKeys(data.consumes, (line) => line.balanceId),
          "Công thức hoặc phân bổ vật tư không hợp lệ.",
        );
        const totals = new Map<string, number>();
        for (const line of data.consumes) {
          const balance = await ctx.balance(line.balanceId),
            identity = identityOf(balance);
          requireCondition(
            availableStock(balance, await ctx.sellable(identity)) >=
              line.quantity,
            "Không đủ vật tư khả dụng.",
          );
          totals.set(
            balance.skuId,
            (totals.get(balance.skuId) ?? 0) + line.quantity,
          );
          await ctx.changeStock(identity, -line.quantity, 0, `Sản xuất ${id}`);
        }
        requireCondition(
          totals.size === recipe.components.length &&
            recipe.components.every(
              (line: { skuId: string; quantity: number }) =>
                totals.get(line.skuId) === line.quantity * data.outputQuantity,
            ),
          "Lượng vật tư không khớp công thức.",
        );
        await ctx.changeStock(
          {
            skuId: data.skuId,
            locationId: data.locationId,
            bin: data.bin,
            lotId: id,
          },
          data.outputQuantity,
          0,
          `Sản xuất ${id}`,
        );
      }
      break;
    }
    case "lotDecision": {
      requireCondition(previous, "Không tìm thấy lô.");
      const data = d.payload;
      if (data.status === "released")
        requireCondition(
          (!previous.expiresAt || previous.expiresAt > ctx.now) &&
            previous.qaChecklist.every((check: string) =>
              data.completedChecks.includes(check),
            ),
          "Hoàn tất kiểm tra chất lượng và hạn sử dụng trước khi duyệt.",
        );
      ctx.put(
        kind,
        id,
        { ...previous, ...data, decisionAt: ctx.now, decisionBy: ctx.uid },
        previous,
      );
      break;
    }
    case "createPurchase": {
      createOnly(previous);
      const data = d.payload;
      await ctx.require("suppliers", data.supplierId);
      requireCondition(
        uniqueKeys(data.lines, (line) => line.skuId),
        "Mỗi mã hàng chỉ có một dòng đặt mua.",
      );
      for (const line of data.lines) {
        await ctx.require("skus", line.skuId);
        safeMoney(line.quantity * line.unitCostVnd);
      }
      ctx.put(kind, id, {
        ...data,
        status: "draft",
        lines: data.lines.map((line) => ({ ...line, received: 0 })),
        receipts: [],
      });
      break;
    }
    case "purchaseState": {
      requireCondition(previous, "Không tìm thấy đơn mua.");
      transition(previous.status, d.payload.status, purchaseTransitions);
      ctx.put(
        kind,
        id,
        {
          ...previous,
          status: d.payload.status,
          stateReason: d.payload.reason,
        },
        previous,
      );
      break;
    }
    case "receivePurchase": {
      requireCondition(
        previous && ["sent", "partial"].includes(previous.status),
        "Đơn mua chưa được gửi hoặc đã kết thúc.",
      );
      const data = d.payload,
        line = previous.lines[data.line];
      requireCondition(
        line && data.quantity <= line.quantity - line.received,
        "Số lượng nhập vượt phần còn lại.",
      );
      const identity = {
        skuId: line.skuId,
        locationId: data.locationId,
        bin: data.bin,
        lotId: data.lotId,
      };
      if (data.lotId) {
        const lot = await ctx.require("lots", data.lotId);
        requireCondition(
          lot.source === "supplier" && ["in-qa", "held"].includes(lot.status),
          "Lô nhập phải được kiểm tra chất lượng trước khi bán.",
        );
      }
      await ctx.changeStock(identity, data.quantity, 0, `Nhập đơn mua ${id}`);
      const lines = previous.lines.map((item: DocumentData, index: number) =>
        index === data.line
          ? { ...item, received: item.received + data.quantity }
          : item,
      );
      // Each receipt is also durably represented by its movement; cap embedded history.
      const receipts = [
        ...previous.receipts,
        { ...data, operationId: ctx.operationId, at: ctx.now },
      ].slice(-40);
      ctx.put(
        kind,
        id,
        {
          ...previous,
          lines,
          receipts,
          status: lines.every(
            (item: DocumentData) => item.received === item.quantity,
          )
            ? "received"
            : "partial",
        },
        previous,
      );
      break;
    }
    case "createTransfer": {
      createOnly(previous);
      const data = d.payload,
        balance = await ctx.balance(data.sourceBalanceId);
      await ctx.require("locations", data.destinationLocationId);
      requireCondition(
        balance.locationId !== data.destinationLocationId ||
          balance.bin !== data.destinationBin,
        "Chọn vị trí đích khác vị trí nguồn.",
      );
      ctx.put(kind, id, {
        ...data,
        status: "planned",
        identity: identityOf(balance),
      });
      break;
    }
    case "transferState": {
      requireCondition(previous, "Không tìm thấy phiếu chuyển.");
      const status = d.payload.status;
      transition(previous.status, status, transferTransitions);
      if (status === "dispatched") {
        const balance = await ctx.balance(previous.sourceBalanceId);
        requireCondition(
          balance.onHand - balance.reserved >= previous.quantity,
          "Không đủ tồn chưa giữ chỗ để chuyển.",
        );
        await ctx.changeStock(
          identityOf(balance),
          -previous.quantity,
          0,
          `Chuyển đi ${id}`,
        );
      }
      if (status === "received")
        await ctx.changeStock(
          {
            ...previous.identity,
            locationId: previous.destinationLocationId,
            bin: previous.destinationBin,
          },
          previous.quantity,
          0,
          `Nhận chuyển ${id}`,
        );
      ctx.put(kind, id, { ...previous, status }, previous);
      break;
    }
    case "createCount": {
      createOnly(previous);
      const data = d.payload;
      requireCondition(
        uniqueKeys(data.balanceIds, (value) => value),
        "Danh sách kiểm kê có vị trí trùng.",
      );
      const staff = (
        await ctx.tx.get(getFirestore().doc(`staffAccess/${data.assigneeId}`))
      ).data();
      requireCondition(
        staff?.active === true &&
          !staff.locked &&
          isStringRoleArray(staff.roles) &&
          staff.roles.some((role) => commerceWriteRoles.counts.includes(role)),
        "Người kiểm kê không có quyền kho.",
      );
      const lines = [];
      for (const balanceId of data.balanceIds) {
        const balance = await ctx.balance(balanceId);
        requireCondition(
          balance.locationId === data.locationId,
          "Vị trí kiểm kê không khớp.",
        );
        lines.push({
          balanceId,
          expected: balance.onHand,
          balanceVersion: balance.version,
          actual: null,
        });
      }
      ctx.put(kind, id, {
        ...data,
        lines,
        status: "scheduled",
        snapshotAt: ctx.now,
      });
      break;
    }
    case "recordCount": {
      requireCondition(
        previous && ["scheduled", "counting"].includes(previous.status),
        "Phiếu kiểm kê đã kết thúc.",
      );
      requireCondition(
        previous.assigneeId === ctx.uid ||
          roles.some((role) => ["OWNER", "OPERATIONS_MANAGER"].includes(role)),
        "Bạn không được phân công kiểm kê.",
      );
      const data = d.payload;
      requireCondition(
        uniqueKeys(data.actual, (line) => line.balanceId),
        "Dòng kiểm kê bị trùng.",
      );
      for (const item of data.actual)
        requireCondition(
          previous.lines.some(
            (line: DocumentData) => line.balanceId === item.balanceId,
          ),
          "Vị trí không thuộc phiếu kiểm kê.",
        );
      const lines = previous.lines.map((line: DocumentData) => ({
        ...line,
        actual:
          data.actual.find((item) => item.balanceId === line.balanceId)
            ?.quantity ?? line.actual,
      }));
      ctx.put(kind, id, { ...previous, lines, status: "counting" }, previous);
      break;
    }
    case "cancelCount": {
      requireCondition(
        previous && ["scheduled", "counting"].includes(previous.status),
        "Phiếu kiểm kê đã kết thúc.",
      );
      allowed(roles, ["OWNER", "OPERATIONS_MANAGER"]);
      ctx.put(
        kind,
        id,
        { ...previous, status: "cancelled", reason: d.payload.reason },
        previous,
      );
      break;
    }
    case "completeCount": {
      requireCondition(
        previous?.status === "counting",
        "Phiếu chưa được kiểm đếm.",
      );
      allowed(roles, ["OWNER", "OPERATIONS_MANAGER"]);
      for (const line of previous.lines) {
        const balance = await ctx.balance(line.balanceId);
        requireCondition(
          line.actual !== null && balance.version === line.balanceVersion,
          "Tồn kho đã thay đổi hoặc chưa đếm đủ. Cần tạo phiếu kiểm kê mới theo số dư hiện tại.",
        );
        const delta = line.actual - balance.onHand;
        if (delta)
          await ctx.changeStock(
            identityOf(balance),
            delta,
            0,
            `Kiểm kê ${id}: ${d.payload.reason}`,
          );
      }
      ctx.put(
        kind,
        id,
        {
          ...previous,
          status: "completed",
          reason: d.payload.reason,
          completedAt: ctx.now,
        },
        previous,
      );
      break;
    }
    case "createSale": {
      createOnly(previous);
      const data = d.payload;
      allowed(roles, ["OWNER", "OPERATIONS_MANAGER"]);
      const contact = await ctx.require("contacts", data.contactId);
      requireCondition(
        data.channel !== "wholesale" || contact.segment === "business",
        "Đơn bán sỉ cần hồ sơ khách hàng doanh nghiệp.",
      );
      requireCondition(
        uniqueKeys(data.lines, (line) => line.balanceId),
        "Phân bổ hàng bị trùng.",
      );
      let totalVnd = 0;
      for (const [index, line] of data.lines.entries()) {
        const balance = await ctx.balance(line.balanceId),
          identity = identityOf(balance);
        requireCondition(
          availableStock(balance, await ctx.sellable(identity)) >=
            line.quantity,
          "Không đủ tồn khả dụng để giữ hàng.",
        );
        totalVnd = safeMoney(totalVnd + line.quantity * line.unitPriceVnd);
        await ctx.changeStock(identity, 0, line.quantity, `Giữ hàng ${id}`);
        ctx.put("reservations", `${id}-${index}`, {
          name: data.name,
          saleId: id,
          balanceId: line.balanceId,
          quantity: line.quantity,
          status: "reserved",
        });
      }
      requireCondition(totalVnd > 0, "Tổng giá trị đơn bán phải lớn hơn 0.");
      ctx.put(kind, id, {
        ...data,
        totalVnd,
        status: "reserved",
        paymentStatus: "unpaid",
        returnedQuantities: data.lines.map(() => 0),
      });
      break;
    }
    case "confirmSalePayment": {
      requireCondition(
        previous &&
          ["reserved", "picked", "packed"].includes(previous.status) &&
          previous.paymentStatus === "unpaid",
        "Đơn bán không còn chờ đối soát.",
      );
      requireCondition(
        d.payload.amount === previous.totalVnd,
        "Số tiền đối soát phải bằng tổng đơn hàng.",
      );
      const key = createHash("sha256")
        .update(normalized(d.payload.reference))
        .digest("hex");
      const ref = getFirestore().doc(`idempotencyKeys/commerce-payment-${key}`);
      requireCondition(
        !(await ctx.tx.get(ref)).exists,
        "Mã chứng từ đã dùng để đối soát đơn khác.",
      );
      // This receipt is an internal reconciliation, not a gateway settlement.
      ctx.tx.create(ref, { saleId: id, actor: ctx.uid, at: ctx.now });
      ctx.put(
        kind,
        id,
        {
          ...previous,
          paymentStatus: "reconciled",
          payment: { ...d.payload, verifiedBy: ctx.uid, verifiedAt: ctx.now },
        },
        previous,
      );
      break;
    }
    case "recordSaleCancellationRefund": {
      requireCondition(
        previous &&
          ["reserved", "picked", "packed"].includes(previous.status) &&
          previous.paymentStatus === "reconciled",
        "Đơn bán không còn ở trạng thái chờ hủy.",
      );
      const remaining = previous.totalVnd - (previous.refundedVnd ?? 0);
      requireCondition(
        d.payload.amount === remaining,
        "Cần đối soát toàn bộ phần còn lại trước khi hủy đơn đã thu tiền.",
      );
      const hash = createHash("sha256")
          .update(normalized(d.payload.reference))
          .digest("hex"),
        ref = getFirestore().doc(`idempotencyKeys/commerce-payment-${hash}`);
      requireCondition(
        !(await ctx.tx.get(ref)).exists,
        "Mã chứng từ đã được dùng.",
      );
      ctx.reserveKey(ref, { saleId: id, actor: ctx.uid, at: ctx.now });
      ctx.put(
        kind,
        id,
        {
          ...previous,
          paymentStatus: "refunded",
          refundedVnd: previous.totalVnd,
          cancellationRefund: {
            ...d.payload,
            verifiedBy: ctx.uid,
            verifiedAt: ctx.now,
          },
        },
        previous,
      );
      break;
    }
    case "saleState": {
      requireCondition(previous, "Không tìm thấy đơn bán.");
      const status = d.payload.status;
      transition(previous.status, status, saleTransitions);
      if (status === "cancelled")
        requireCondition(
          ["unpaid", "refunded"].includes(previous.paymentStatus),
          "Đơn đã đối soát cần xử lý tài chính trước khi hủy.",
        );
      if (status === "dispatched")
        requireCondition(
          previous.paymentStatus === "reconciled",
          "Đơn chưa được tài chính đối soát.",
        );
      if (status === "cancelled" || status === "dispatched")
        for (const [index, line] of previous.lines.entries()) {
          const allocation = await ctx.require(
              "reservations",
              `${id}-${index}`,
            ),
            balance = await ctx.balance(line.balanceId),
            identity = identityOf(balance);
          requireCondition(
            allocation.status === "reserved" &&
              allocation.quantity === line.quantity,
            "Giữ chỗ hàng không khớp.",
          );
          if (status === "dispatched")
            requireCondition(
              await ctx.sellable(identity),
              "Lô hàng chưa được duyệt hoặc đã hết hạn.",
            );
          await ctx.changeStock(
            identity,
            status === "dispatched" ? -line.quantity : 0,
            -line.quantity,
            `${status === "dispatched" ? "Xuất" : "Hủy giữ"} đơn ${id}`,
          );
          ctx.put(
            "reservations",
            `${id}-${index}`,
            {
              ...allocation,
              status: status === "dispatched" ? "fulfilled" : "released",
            },
            allocation,
          );
        }
      ctx.put(kind, id, { ...previous, status }, previous);
      break;
    }
    case "createReturn": {
      createOnly(previous);
      const data = d.payload,
        sale = await ctx.require("sales", data.saleId),
        line = sale.lines[data.line];
      requireCondition(
        sale.status === "delivered" &&
          line &&
          data.quantity <= line.quantity - sale.returnedQuantities[data.line],
        "Số lượng hoàn trả vượt số đã giao.",
      );
      const returnedQuantities = [...sale.returnedQuantities];
      returnedQuantities[data.line] += data.quantity;
      ctx.put("sales", data.saleId, { ...sale, returnedQuantities }, sale);
      ctx.put(kind, id, {
        ...data,
        balanceId: line.balanceId,
        status: "requested",
        refundStatus: "unreviewed",
      });
      break;
    }
    case "recordStockRefund": {
      requireCondition(
        previous?.status === "inspected" &&
          previous.refundStatus === "unreviewed",
        "Hồ sơ chưa đủ điều kiện hoặc đã đối soát hoàn tiền.",
      );
      const sale = await ctx.require("sales", previous.saleId),
        line = sale.lines[previous.line];
      const total = (sale.refundedVnd ?? 0) + d.payload.amount;
      requireCondition(
        sale.paymentStatus === "reconciled" &&
          d.payload.amount <= line.unitPriceVnd * previous.quantity &&
          total <= sale.totalVnd,
        "Số tiền hoàn vượt số tiền đủ điều kiện.",
      );
      const key = createHash("sha256")
          .update(normalized(d.payload.reference))
          .digest("hex"),
        ref = getFirestore().doc(`idempotencyKeys/commerce-payment-${key}`);
      requireCondition(
        !(await ctx.tx.get(ref)).exists,
        "Mã chứng từ đã được dùng.",
      );
      ctx.reserveKey(ref, { returnId: id, actor: ctx.uid, at: ctx.now });
      ctx.put("sales", previous.saleId, { ...sale, refundedVnd: total }, sale);
      ctx.put(
        kind,
        id,
        {
          ...previous,
          refundStatus: "reconciled",
          refund: { ...d.payload, verifiedBy: ctx.uid, verifiedAt: ctx.now },
        },
        previous,
      );
      break;
    }
    case "inspectReturn": {
      requireCondition(
        previous?.status === "requested",
        "Hồ sơ trả hàng đã được xử lý.",
      );
      const data = d.payload;
      const balance = await ctx.balance(previous.balanceId),
        identity = identityOf(balance);
      if (data.disposition === "restock") {
        requireCondition(
          await ctx.sellable(identity),
          "Lô không còn đủ điều kiện bán lại.",
        );
        await ctx.changeStock(
          identity,
          previous.quantity,
          0,
          `Nhập hàng trả ${id}`,
        );
      }
      if (data.disposition === "quarantine") {
        const lotId = `return-${createHash("sha256").update(id).digest("hex")}`;
        ctx.put("lots", lotId, {
          name: `Hàng trả ${id}`,
          skuId: identity.skuId,
          locationId: identity.locationId,
          bin: identity.bin,
          source: "return",
          manufacturedAt: 0,
          expiresAt: 0,
          qaChecklist: ["Kiểm tra tình trạng hàng trả"],
          completedChecks: [],
          status: "held",
          reason: data.notes,
        });
        await ctx.changeStock(
          { ...identity, lotId },
          previous.quantity,
          0,
          `Cách ly hàng trả ${id}`,
        );
      }
      if (data.disposition === "reject") {
        const sale = await ctx.require("sales", previous.saleId);
        const quantities = [...sale.returnedQuantities];
        quantities[previous.line] -= previous.quantity;
        ctx.put(
          "sales",
          previous.saleId,
          { ...sale, returnedQuantities: quantities },
          sale,
        );
      }
      ctx.put(
        kind,
        id,
        {
          ...previous,
          ...data,
          status: "inspected",
          refundStatus:
            data.disposition === "reject" ? "not-eligible" : "unreviewed",
          inspectedAt: ctx.now,
        },
        previous,
      );
      break;
    }
  }
  return id;
}
export const commerceCommand = onCall(options, async (req: CallableRequest) => {
  const uid = requireVerifiedGoogle(req.auth),
    parsed = commerceCommandSchema.safeParse(req.data);
  if (!parsed.success) invalid("Thông tin thao tác không hợp lệ.");
  const d = parsed.data,
    kind = d.action === "saveMaster" ? d.kind : actionKinds[d.action];
  const db = getFirestore(),
    now = Date.now(),
    hash = createHash("sha256").update(JSON.stringify(d)).digest("hex");
  const operation = db.doc(`idempotencyKeys/commerce-${uid}-${d.operationId}`);
  return db.runTransaction(async (tx) => {
    const roles = await authorize(tx, uid);
    allowed(
      roles,
      [
        "confirmSalePayment",
        "recordStockRefund",
        "recordSaleCancellationRefund",
      ].includes(d.action)
        ? financeRoles
        : commerceWriteRoles[kind],
    );
    if (
      [
        "openingBalance",
        "completeCount",
        "confirmSalePayment",
        "recordStockRefund",
        "recordSaleCancellationRefund",
        "lotDecision",
      ].includes(d.action) ||
      kind === "settings"
    ) {
      if (!recentMfa(req.auth!.token, now))
        throw new HttpsError(
          "failed-precondition",
          "Cần xác thực hai lớp gần đây.",
          { reason: "RECENT_MFA_REQUIRED" },
        );
    }
    const replay = await tx.get(operation);
    if (replay.exists) {
      requireCondition(
        replay.data()!.hash === hash,
        "Mã thao tác đã được dùng với nội dung khác.",
      );
      return replay.data()!.result;
    }
    const ctx = new CommerceTransaction(tx, uid, d.operationId, now);
    const id = await applyCommand(ctx, d, kind, roles);
    ctx.flush();
    const result = { id };
    tx.create(operation, { hash, result, at: now, actor: uid });
    tx.create(db.collection("auditEvents").doc(), {
      actor: uid,
      action: `commerce.${d.action}`,
      entity: kind,
      resourceId: id,
      createdAt: now,
      operationId: d.operationId,
    });
    return result;
  });
});

export const commerceReports = onCall(options, async (req) => {
  const uid = requireVerifiedGoogle(req.auth);
  const parsed = z
    .object({
      from: z
        .number()
        .int()
        .nonnegative()
        .max(8640000000000000 - 7 * 3600000),
      to: z
        .number()
        .int()
        .positive()
        .max(8640000000000000 - 7 * 3600000),
    })
    .strict()
    .safeParse(req.data);
  if (
    !parsed.success ||
    parsed.data.from >= parsed.data.to ||
    parsed.data.to - parsed.data.from > 366 * 86400000
  )
    invalid("Khoảng báo cáo không hợp lệ.");
  return getFirestore().runTransaction(async (tx) => {
    const roles = await authorize(tx, uid);
    allowed(roles, ["OWNER", "OPERATIONS_MANAGER"]);
    const db = getFirestore(),
      now = Date.now(),
      { from, to } = parsed.data;
    const [skus, balances, lots, purchases, sales, transfers, counts, setting] =
      await Promise.all([
        tx.get(db.collection(collectionNames.skus).limit(501)),
        tx.get(db.collection(collectionNames.balances).limit(501)),
        tx.get(db.collection(collectionNames.lots).limit(501)),
        tx.get(db.collection(collectionNames.purchaseOrders).limit(501)),
        tx.get(
          db
            .collection(collectionNames.sales)
            .where("createdAt", ">=", from)
            .where("createdAt", "<", to)
            .limit(501),
        ),
        tx.get(db.collection(collectionNames.transfers).limit(501)),
        tx.get(db.collection(collectionNames.counts).limit(501)),
        tx.get(doc("settings", "company")),
      ]);
    const truncated = [
      skus,
      balances,
      lots,
      purchases,
      sales,
      transfers,
      counts,
    ].some((result) => result.size > 500);
    const lotMap = new Map(
      lots.docs.slice(0, 500).map((row) => [row.id, row.data()]),
    );
    const orders = sales.docs.slice(0, 500).map((row) => row.data());
    const delivered = orders.filter((row) => row.status === "delivered");
    const contactIds = [...new Set<string>(orders.map((row) => row.contactId))];
    const contactRows = await Promise.all(
      contactIds.map((id) => tx.get(doc("contacts", id))),
    );
    const businessContacts = new Set(
      contactRows
        .filter((row) => row.exists && row.data()!.segment === "business")
        .map((row) => row.id),
    );
    const businessOrders = orders.filter((row) =>
      businessContacts.has(row.contactId),
    );
    const hours = Array.from({ length: 6 }, (_, index) => ({
      start: index * 4,
      orders: 0,
    }));
    for (const order of orders) {
      const hour = new Date(order.createdAt + 7 * 3600000).getUTCHours();
      hours[Math.floor(hour / 4)].orders++;
    }
    const soldBySku = new Map<string, number>();
    for (const sale of delivered)
      for (const line of sale.lines) {
        const skuId = String(line.balanceId).split("_")[0];
        soldBySku.set(skuId, (soldBySku.get(skuId) ?? 0) + line.quantity);
      }
    const stock = skus.docs.slice(0, 500).map((row) => {
      const sku = row.data(),
        own = balances.docs
          .slice(0, 500)
          .map((doc) => doc.data())
          .filter((balance) => balance.skuId === row.id);
      let onHand = 0,
        reserved = 0,
        available = 0,
        quarantined = 0;
      for (const balance of own) {
        const sellable =
          !balance.lotId ||
          lotSellable(
            lotMap.get(balance.lotId) as
              { status: string; expiresAt: number } | undefined,
            now,
          );
        onHand += balance.onHand;
        reserved += balance.reserved;
        available += availableStock(balance as StockBalance, sellable);
        quarantined += sellable ? 0 : balance.onHand;
      }
      const onOrder = purchases.docs
        .slice(0, 500)
        .map((p) => p.data())
        .filter((p) => ["sent", "partial"].includes(p.status))
        .flatMap((p) => p.lines)
        .filter((line) => line.skuId === row.id)
        .reduce((sum, line) => sum + line.quantity - line.received, 0);
      return {
        id: row.id,
        name: sku.name,
        code: sku.code,
        unit: sku.unit,
        supplierId: sku.supplierId,
        reorderQuantity: sku.reorderQuantity,
        reorderLevel: sku.reorderLevel,
        onHand,
        reserved,
        available,
        quarantined,
        onOrder,
        soldUnits: soldBySku.get(row.id) ?? 0,
        daysCover: soldBySku.get(row.id)
          ? Math.floor(
              (available * (to - from)) / 86400000 / soldBySku.get(row.id)!,
            )
          : null,
      };
    });
    const reconciled = orders.filter((row) =>
      ["reconciled", "refunded"].includes(row.paymentStatus),
    );
    const channels = ["retail", "wholesale", "studio"].map((channel) => ({
      channel,
      orders: orders.filter((row) => row.channel === channel).length,
      reconciledVnd: reconciled
        .filter((row) => row.channel === channel)
        .reduce((sum, row) => sum + row.totalVnd, 0),
    }));
    const counted = counts.docs
      .slice(0, 500)
      .filter((row) => row.data().status === "completed")
      .flatMap((row) => row.data().lines);
    const reconciledVnd = reconciled.reduce(
      (sum, row) => sum + row.totalVnd,
      0,
    );
    const refundedVnd = reconciled.reduce(
      (sum, row) => sum + (row.refundedVnd ?? 0),
      0,
    );
    const configured = setting.data();
    const series = commerceSalesSeries(
      orders.map((order) => ({
        createdAt: order.createdAt,
        status: order.status,
        paymentStatus: order.paymentStatus,
        totalVnd: order.totalVnd,
        refundedVnd: order.refundedVnd,
      })),
      from,
      to,
    );
    return {
      asOf: now,
      truncated,
      stock,
      countAccuracy: counted.length
        ? counted.filter((line) => line.actual === line.expected).length /
          counted.length
        : null,
      goalVnd: configured?.revenueGoalVnd ?? null,
      expiryAlertDays: configured?.expiryAlertDays ?? null,
      expiring: configured?.expiryAlertDays
        ? lots.docs
            .slice(0, 500)
            .filter(
              (row) =>
                row.data().expiresAt > now &&
                row.data().expiresAt <=
                  now + configured.expiryAlertDays * 86400000,
            )
            .map((row) => ({ id: row.id, name: row.data().name }))
        : [],
      sales: {
        orders: orders.length,
        reconciledVnd,
        refundedVnd,
        averageVnd: reconciled.length
          ? Math.round(reconciledVnd / reconciled.length)
          : null,
        delivered: delivered.length,
        channels,
        businessOrders: businessOrders.length,
        businessCustomers: new Set(businessOrders.map((row) => row.contactId))
          .size,
        hours,
        ...series,
      },
      expired: lots.docs
        .slice(0, 500)
        .filter(
          (row) => row.data().expiresAt > 0 && row.data().expiresAt <= now,
        )
        .map((row) => ({ id: row.id, name: row.data().name })),
      held: lots.docs
        .slice(0, 500)
        .filter((row) => row.data().status !== "released")
        .map((row) => ({ id: row.id, name: row.data().name })),
      inTransit: transfers.docs
        .slice(0, 500)
        .filter((row) => row.data().status === "dispatched").length,
    };
  });
});

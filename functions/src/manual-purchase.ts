import { getFirestore, type Transaction } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import {
  manualPurchaseConfigSchema,
  defaultPurchaseFees,
  type ManualPurchaseConfig,
} from "../../packages/domain/us-purchase";
import {
  requireVerifiedGoogle,
  isStringRoleArray,
  recentMfa,
} from "./auth/guards";
import { settleManualPayment } from "./purchase-settlement";

const options = {
  region: "asia-southeast1",
  enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true",
};
export const manualConfigPath = "settings/manualPurchase";
export function manualPolicy(config: ManualPurchaseConfig, version: number) {
  const usd = { numerator: config.usdRateVnd, denominator: 100 };
  return {
    enabled: true,
    approved: true,
    version,
    serviceBps: 0,
    termsVersion: "us-purchase-v1",
    effectiveFrom: 0,
    expiresAt: Number.MAX_SAFE_INTEGER,
    rates: { USD: usd, JPY: usd, KRW: usd },
  };
}
export function manualBank(config: ManualPurchaseConfig) {
  return {
    bankName: config.bankName,
    bankHolder: config.bankHolder,
    bankAccount: config.bankAccount,
  };
}
export async function requireManualStaff(
  tx: Transaction,
  uid: string,
  roles: string[],
) {
  const db = getFirestore();
  const [access, user] = await tx.getAll(
    db.doc(`staffAccess/${uid}`),
    db.doc(`users/${uid}`),
  );
  const staff = access.data();
  if (
    staff?.active !== true ||
    staff.locked ||
    user.data()?.locked ||
    !isStringRoleArray(staff.roles) ||
    !staff.roles.some((role: string) => roles.includes(role))
  )
    throw new HttpsError(
      "permission-denied",
      "Bạn chưa có quyền thực hiện thao tác này.",
    );
}
export const publicPurchaseConfig = onCall(options, async () => {
  const db = getFirestore();
  const config = manualPurchaseConfigSchema.safeParse(
    (await db.doc(manualConfigPath).get()).data()?.config,
  );
  if (!config.success) {
    const [upfront, legacy] = await db.getAll(
      db.doc("settings/upfrontCheckout"),
      db.doc("settings/pricing"),
    );
    const now = Date.now();
    const row = [upfront, legacy].find(
      (item) =>
        item.get("approved") === true &&
        item.get("effectiveFrom") <= now &&
        item.get("expiresAt") > now,
    );
    const fx = row?.get("rates.USD");
    if (
      !fx ||
      !Number.isSafeInteger(fx.numerator) ||
      !Number.isSafeInteger(fx.denominator) ||
      fx.numerator <= 0 ||
      fx.denominator <= 0
    )
      return null;
    const usdRateVnd = Math.ceil((fx.numerator * 100) / fx.denominator);
    return {
      usdRateVnd,
      ...defaultPurchaseFees(usdRateVnd),
      messengerUrl: "",
      zaloUrl: "",
      checkoutReady: false,
    };
  }
  const { usdRateVnd, serviceFeeVnd, shippingPerLbVnd, messengerUrl, zaloUrl } =
    config.data;
  return {
    usdRateVnd,
    serviceFeeVnd,
    shippingPerLbVnd,
    messengerUrl,
    zaloUrl,
    checkoutReady: true,
  };
});
export const manualPurchaseSettings = onCall(options, async (req) => {
  const uid = requireVerifiedGoogle(req.auth);
  const command = z
    .discriminatedUnion("action", [
      z.object({ action: z.literal("read") }).strict(),
      z
        .object({
          action: z.literal("save"),
          expectedVersion: z.number().int().nonnegative(),
          config: manualPurchaseConfigSchema,
        })
        .strict(),
    ])
    .safeParse(req.data);
  if (!command.success)
    throw new HttpsError(
      "invalid-argument",
      "Kiểm tra thông tin phí và chuyển khoản.",
    );
  if (
    command.data.action === "save" &&
    process.env.FUNCTIONS_EMULATOR !== "true" &&
    !recentMfa(req.auth!.token, Date.now())
  )
    throw new HttpsError(
      "failed-precondition",
      "Cần đăng nhập lại và xác thực hai lớp.",
      { reason: "RECENT_MFA_REQUIRED" },
    );
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    await requireManualStaff(tx, uid, ["OWNER"]);
    const ref = db.doc(manualConfigPath);
    const [row, pricing, legacy] = await tx.getAll(
      ref,
      db.doc("settings/upfrontCheckout"),
      db.doc("settings/pricing"),
    );
    const version = Number(row.get("version") ?? 0);
    if (command.data.action === "read")
      return {
        version,
        config: row.get("config") ?? null,
        usdRate: pricing.get("rates.USD") ?? legacy.get("rates.USD") ?? null,
      };
    if (version !== command.data.expectedVersion)
      throw new HttpsError(
        "aborted",
        "Cấu hình đã thay đổi. Tải lại trước khi lưu.",
      );
    tx.set(ref, {
      config: command.data.config,
      version: version + 1,
      updatedAt: Date.now(),
      updatedBy: uid,
    });
    tx.create(db.collection("auditEvents").doc(), {
      action: "manualPurchaseSettingsSaved",
      actor: uid,
      resourceId: "manualPurchase",
      createdAt: Date.now(),
    });
    return { version: version + 1, config: command.data.config };
  });
});
export const reportManualTransfer = onCall(options, async (req) => {
  const uid = requireVerifiedGoogle(req.auth);
  const id = z.string().uuid().safeParse(req.data?.id);
  if (!id.success)
    throw new HttpsError("invalid-argument", "Mã thanh toán chưa hợp lệ.");
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`purchaseCheckouts/${id.data}`);
    const [checkout, user, access] = await tx.getAll(
      ref,
      db.doc(`users/${uid}`),
      db.doc(`staffAccess/${uid}`),
    );
    if (
      checkout.get("ownerId") !== uid ||
      checkout.get("provider") !== "manual" ||
      user.get("locked") ||
      access.get("locked")
    )
      throw new HttpsError(
        "permission-denied",
        "Chưa mở được lượt thanh toán.",
      );
    if (checkout.get("state") !== "pending")
      return { id: id.data, state: checkout.get("state") };
    const reportedAt = checkout.get("transferReportedAt") ?? Date.now();
    if (!checkout.get("transferReportedAt"))
      tx.update(ref, {
        transferReportedAt: reportedAt,
        version: checkout.get("version") + 1,
      });
    return { id: id.data, state: "pending", transferReportedAt: reportedAt };
  });
});
export const manualPurchasePayments = onCall(options, async (req) => {
  const uid = requireVerifiedGoogle(req.auth);
  const command = z
    .discriminatedUnion("action", [
      z.object({ action: z.literal("list") }).strict(),
      z
        .object({
          action: z.literal("confirm"),
          id: z.string().uuid(),
          amount: z.number().int().positive().max(1e12),
          reference: z
            .string()
            .trim()
            .min(3)
            .max(100)
            .regex(/^[A-Za-z0-9 _.-]+$/),
        })
        .strict(),
      z.object({ action: z.literal("cancel"), id: z.string().uuid() }).strict(),
    ])
    .safeParse(req.data);
  if (!command.success)
    throw new HttpsError(
      "invalid-argument",
      "Kiểm tra mã giao dịch và số tiền.",
    );
  const db = getFirestore();
  if (command.data.action !== "list") {
    if (
      process.env.FUNCTIONS_EMULATOR !== "true" &&
      !recentMfa(req.auth!.token, Date.now())
    )
      throw new HttpsError(
        "failed-precondition",
        "Cần đăng nhập lại và xác thực hai lớp.",
        { reason: "RECENT_MFA_REQUIRED" },
      );
    return settleManualPayment(uid, command.data);
  }
  return db.runTransaction(async (tx) => {
    await requireManualStaff(tx, uid, ["OWNER", "FINANCE"]);
    const snapshot = await tx.get(
      db
        .collection("purchaseCheckouts")
        .where("provider", "==", "manual")
        .where("state", "==", "pending")
        .limit(100),
    );
    return {
      rows: snapshot.docs.map((doc) => {
        const row = doc.data();
        return {
          id: doc.id,
          total: row.total,
          createdAt: row.createdAt,
          transferNote: row.transferNote,
          ...(row.transferReportedAt
            ? { transferReportedAt: row.transferReportedAt }
            : {}),
          recipient: row.recipient?.recipient,
          lines: row.lines,
        };
      }),
    };
  });
});

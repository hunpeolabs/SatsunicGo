import { createHmac } from "node:crypto";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";
import { z } from "zod";
import { requireVerifiedGoogle } from "../auth/guards";
import { riskActionSchema } from "../../../packages/domain/risk-admission";
import {
  assessRiskToken,
  readRiskPolicy,
  riskDigest,
  riskFailure,
  riskQuota,
  riskRecentId,
} from "./risk-admission";

export const riskGuestQuotaKey = defineSecret("GUEST_TRACKING_QUOTA_KEY");
export function guestRiskPrincipal(req: CallableRequest) {
  const key =
    process.env.FUNCTIONS_EMULATOR === "true"
      ? "synthetic-emulator-guest-tracking-key"
      : riskGuestQuotaKey.value();
  if (key.length < 32) throw riskFailure();
  return (
    "guest:" +
    createHmac("sha256", key)
      .update(req.rawRequest?.ip ?? "unknown")
      .digest("hex")
  );
}
export const riskChallenge = onCall(
  {
    region: "asia-southeast1",
    maxInstances: 2,
    concurrency: 8,
    timeoutSeconds: 20,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true",
    secrets:
      process.env.FUNCTIONS_EMULATOR === "true" ? [] : [riskGuestQuotaKey],
  },
  async (req) => {
    const parsed = z
      .object({
        attemptId: z.string().uuid(),
        token: z.string().min(1).max(12000),
      })
      .strict()
      .safeParse(req.data);
    if (!parsed.success)
      throw new HttpsError(
        "invalid-argument",
        "Thông tin xác minh chưa hợp lệ.",
      );
    const policy = await readRiskPolicy();
    if (!policy) throw riskFailure("RISK_ATTEMPT_EXPIRED");
    await riskQuota(
      req.auth?.uid ? "user:" + req.auth.uid : guestRiskPrincipal(req),
      policy,
    );
    const db = getFirestore();
    const attempts = await db
      .collection("riskAttempts")
      .where("attemptId", "==", parsed.data.attemptId)
      .limit(1)
      .get();
    const attempt = attempts.docs[0],
      action = riskActionSchema.safeParse(attempt?.get("action"));
    if (!attempt || !action.success) throw riskFailure("RISK_ATTEMPT_EXPIRED");
    const principal =
      action.data === "guest_tracking"
        ? guestRiskPrincipal(req)
        : "user:" + requireVerifiedGoogle(req.auth);
    if (action.data !== "guest_tracking") {
      const uid = requireVerifiedGoogle(req.auth);
      const [user, staff] = await db.getAll(
        db.doc(`users/${uid}`),
        db.doc(`staffAccess/${uid}`),
      );
      if (user.get("locked") || staff.get("locked"))
        throw new HttpsError(
          "permission-denied",
          "Tài khoản chưa thể tiếp tục thao tác.",
        );
    }
    if (
      attempt.get("principal") !== riskDigest(principal) ||
      attempt.get("policy") !== policy.version ||
      attempt.get("expiresAt") <= Date.now() ||
      policy.actions[action.data] !== "challenge"
    )
      throw riskFailure("RISK_ATTEMPT_EXPIRED");
    const ref = db.doc(`riskGrants/${attempt.id}`),
      prior = await ref.get();
    if (
      prior.exists &&
      prior.get("scope") === attempt.get("scope") &&
      prior.get("policy") === policy.version &&
      prior.get("expiresAt") > Date.now()
    )
      return { grantId: ref.id }; // Idempotent acknowledgement; no token replay/provider retry.
    await assessRiskToken(
      parsed.data.token,
      policy.challengeKey,
      action.data,
      policy,
      true,
    );
    await db.runTransaction(async (tx) => {
      const [fresh, grant, settings] = await tx.getAll(
        attempt.ref,
        ref,
        db.doc("settings/riskAdmission"),
      );
      if (
        fresh.get("attemptId") !== parsed.data.attemptId ||
        fresh.get("scope") !== attempt.get("scope") ||
        fresh.get("principal") !== riskDigest(principal) ||
        fresh.get("expiresAt") <= Date.now() ||
        settings.get("version") !== policy.version ||
        settings.get("expiresAt") <= Date.now() ||
        settings.get(`actions.${action.data}`) !== "challenge"
      )
        throw riskFailure("RISK_ATTEMPT_EXPIRED");
      if (
        grant.exists &&
        (grant.get("scope") !== fresh.get("scope") ||
          grant.get("usedAt") !== null)
      )
        throw riskFailure("RISK_SCOPE_CHANGED");
      if (
        grant.exists &&
        grant.get("expiresAt") > Date.now() &&
        grant.get("policy") === policy.version
      )
        return;
      tx.update(attempt.ref, { state: "verified", verifiedAt: Date.now() });
      tx.set(ref, {
        scope: fresh.get("scope"),
        principal: riskDigest(principal),
        action: action.data,
        policy: policy.version,
        expiresAt: fresh.get("expiresAt"),
        usedAt: null,
        deleteAfter: Timestamp.fromMillis(Date.now() + 86400000),
      });
      tx.set(db.doc(`riskGrants/${riskRecentId(principal, action.data)}`), {
        kind: "recent-verification",
        policy: policy.version,
        expiresAt: Math.min(Date.now() + 600000, policy.expiresAt),
        deleteAfter: Timestamp.fromMillis(Date.now() + 86400000),
      });
    });
    return { grantId: ref.id };
  },
);

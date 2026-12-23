import { createHash, randomUUID } from "node:crypto";
import { getApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type Transaction,
} from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { info } from "firebase-functions/logger";
import { z } from "zod";
import {
  admitRiskAssessment,
  riskActionSchema,
  splitRiskTransport,
  type RiskAction,
  type RiskMetadata,
} from "../../../packages/domain/risk-admission";

const keySchema = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);
export const riskPolicySchema = z
  .object({
    version: z.number().int().positive().safe(),
    expiresAt: z.number().int().positive().safe(),
    scoreKey: keySchema,
    challengeKey: keySchema,
    hostnames: z
      .array(z.string().regex(/^[a-zA-Z0-9.-]{1,253}$/))
      .min(1)
      .max(20),
    maxAssessmentsPerMinute: z.number().int().min(1).max(1000),
    maxAssessmentsPerMonth: z.number().int().min(1).max(1000000),
    maxPrincipalAssessmentsPerMinute: z.number().int().min(1).max(30),
    challengeBelow: z.number().min(0).max(0.5),
    actions: z.record(
      riskActionSchema,
      z.enum(["off", "observe", "challenge"]),
    ),
  })
  .strict()
  .refine((p) => p.scoreKey !== p.challengeKey);
export type RiskPolicy = z.infer<typeof riskPolicySchema>;
export const riskDigest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const riskRecentId = (principal: string, action: RiskAction) =>
  `recent-${riskDigest({ principal, action })}`;
export function riskFailure(reason = "RISK_UNAVAILABLE") {
  return new HttpsError(
    "unavailable",
    "Chưa xác minh được lúc này. Nội dung vẫn được giữ; bạn có thể thử lại.",
    { reason },
  );
}
export function riskTransport(value: unknown) {
  try {
    return splitRiskTransport(value);
  } catch {
    throw new HttpsError("invalid-argument", "Thông tin xác minh chưa hợp lệ.");
  }
}
export async function readRiskPolicy() {
  if (process.env.RISK_ADMISSION_ENABLED !== "true") return null;
  const row = await getFirestore().doc("settings/riskAdmission").get();
  if (!row.exists) throw riskFailure("RISK_CONFIGURATION_UNAVAILABLE");
  const parsed = riskPolicySchema.safeParse(row.data());
  if (!parsed.success || parsed.data.expiresAt <= Date.now())
    throw riskFailure("RISK_CONFIGURATION_UNAVAILABLE");
  return parsed.data;
}
export async function riskQuota(principal: string, policy: RiskPolicy) {
  const db = getFirestore(),
    now = Date.now(),
    minute = Math.floor(now / 60000),
    month = new Date(now).toISOString().slice(0, 7);
  return db.runTransaction(async (tx) => {
    const refs = [
      db.doc(`riskQuotas/global-${minute}`),
      db.doc(`riskQuotas/${riskDigest(principal)}-${minute}`),
      db.doc(`riskQuotas/month-${month}`),
    ];
    const rows = await tx.getAll(...refs);
    const limits = [
      policy.maxAssessmentsPerMinute,
      policy.maxPrincipalAssessmentsPerMinute,
      policy.maxAssessmentsPerMonth,
    ];
    const counts = rows.map((row) => (row.exists ? row.get("count") : 0));
    for (let i = 0; i < rows.length; i++) {
      const count = counts[i];
      if (!Number.isSafeInteger(count) || count < 0) throw riskFailure();
      if (count >= limits[i]) {
        if (i === 2)
          throw new HttpsError(
            "resource-exhausted",
            "Xác minh đang tạm dừng do đạt giới hạn tháng. Nội dung của bạn vẫn được giữ.",
            { reason: "RISK_MONTHLY_LIMIT" },
          );
        throw new HttpsError(
          "resource-exhausted",
          "Bạn thử lại sau một phút nhé.",
          { reason: "RISK_RATE_LIMITED", retryAfter: 60 },
        );
      }
    }
    rows.forEach((_, i) =>
      tx.set(refs[i], {
        count: counts[i] + 1,
        deleteAfter: Timestamp.fromMillis(
          i === 2
            ? Date.UTC(
                new Date(now).getUTCFullYear(),
                new Date(now).getUTCMonth() + 1,
                2,
              )
            : now + 120000,
        ),
      }),
    );
    return counts[1];
  });
}

/** Fixed provider endpoint, service identity, bounded response, no retry or raw logging. */
export async function assessRiskToken(
  token: string,
  siteKey: string,
  action: RiskAction,
  policy: RiskPolicy,
  challenge = false,
) {
  const started = Date.now();
  const project = process.env.GCLOUD_PROJECT;
  if (!project || !/^[a-z][a-z0-9-]{4,62}$/.test(project)) throw riskFailure();
  const credential = getApp().options.credential;
  if (!credential) throw riskFailure();
  try {
    const deadline = AbortSignal.timeout(8000);
    const auth = await new Promise<
      Awaited<ReturnType<typeof credential.getAccessToken>>
    >((resolve, reject) => {
      const abort = () => reject(riskFailure());
      deadline.addEventListener("abort", abort, { once: true });
      credential.getAccessToken().then(
        (value) => {
          deadline.removeEventListener("abort", abort);
          resolve(value);
        },
        (error) => {
          deadline.removeEventListener("abort", abort);
          reject(error);
        },
      );
    });
    const response = await fetch(
      `https://recaptchaenterprise.googleapis.com/v1/projects/${project}/assessments`,
      {
        method: "POST",
        redirect: "error",
        signal: deadline,
        headers: {
          Authorization: `Bearer ${auth.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          event: { token, siteKey, expectedAction: action },
        }),
      },
    );
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw riskFailure();
    }
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > 32768) throw riskFailure();
        chunks.push(next.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const score = admitRiskAssessment(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
      { action, hostnames: policy.hostnames, now: Date.now(), challenge },
    );
    info("risk_assessment", {
      action,
      challenge,
      outcome: "valid",
      durationMs: Date.now() - started,
    });
    return score;
  } catch {
    info("risk_assessment", {
      action,
      challenge,
      outcome: "unavailable",
      durationMs: Date.now() - started,
    });
    throw riskFailure(
      challenge ? "RISK_CHALLENGE_UNCONFIRMED" : "RISK_UNAVAILABLE",
    );
  }
}

export type RiskAdmission = { id: string; scope: string; policy: number };
export function riskScope(
  principal: string,
  action: RiskAction,
  business: unknown,
  operationId: string,
) {
  return riskDigest({
    principal: riskDigest(principal),
    action,
    payload: riskDigest(business),
    operationId,
  });
}
export async function prepareRiskAdmission(
  principal: string,
  action: RiskAction,
  business: unknown,
  risk: RiskMetadata | undefined,
  operationId?: string,
): Promise<RiskAdmission | undefined> {
  const policy = await readRiskPolicy();
  if (!policy || policy.actions[action] === "off") return;
  const enforcing = policy.actions[action] === "challenge";
  const operation = operationId ?? risk?.operationId;
  if (!operation || (risk && risk.operationId !== operation)) {
    if (!enforcing) return;
    throw riskFailure("RISK_CLIENT_UPDATE_REQUIRED");
  }
  // Rollback to observation must also ignore attempts/grants issued by enforcement.
  if (!enforcing) {
    if (risk?.token) {
      try {
        await riskQuota(principal, policy);
        await assessRiskToken(risk.token, policy.scoreKey, action, policy);
      } catch {
        /* Observation never changes the business outcome. */
      }
    }
    return;
  }
  const db = getFirestore(),
    now = Date.now(),
    scope = riskScope(principal, action, business, operation);
  const id = riskDigest({ principal, action, operation });
  const grantRef = db.doc(`riskGrants/${id}`),
    grant = await grantRef.get();
  if (grant.exists) {
    if (grant.get("scope") !== scope) throw riskFailure("RISK_SCOPE_CHANGED");
    if (risk?.grantId && risk.grantId !== id)
      throw riskFailure("RISK_INVALID_GRANT");
    if (grant.get("usedAt") !== null)
      throw riskFailure("RISK_OPERATION_ALREADY_ADMITTED");
    if (grant.get("policy") === policy.version && grant.get("expiresAt") > now)
      return { id, scope, policy: policy.version };
  }
  if (risk?.grantId && !grant.exists) throw riskFailure("RISK_INVALID_GRANT");
  const attemptRef = db.doc(`riskAttempts/${id}`),
    prior = await attemptRef.get();
  if (
    prior.exists &&
    prior.get("scope") === scope &&
    prior.get("policy") === policy.version &&
    prior.get("expiresAt") > now
  ) {
    throw new HttpsError("failed-precondition", "Xác minh để tiếp tục.", {
      reason: "CHALLENGE_REQUIRED",
      action,
      attemptId: prior.get("attemptId"),
      siteKey: policy.challengeKey,
      expiresAt: prior.get("expiresAt"),
    });
  }
  if (!risk?.token) {
    if (!enforcing) return;
    throw riskFailure("RISK_TOKEN_REQUIRED");
  }
  let score: number, pressure: number;
  try {
    pressure = await riskQuota(principal, policy);
    score = await assessRiskToken(risk.token, policy.scoreKey, action, policy);
  } catch (error) {
    if (!enforcing) return;
    throw error;
  }
  if (!enforcing) return;
  const recent = await db
    .doc(`riskGrants/${riskRecentId(principal, action)}`)
    .get();
  const recentlyVerified =
    recent.get("policy") === policy.version &&
    recent.get("expiresAt") > Date.now();
  // A recent human verification reduces repetition; new abuse pressure/severe risk wins.
  if (
    (score < policy.challengeBelow && (!recentlyVerified || score < 0.1)) ||
    (pressure >= 6 && score < 0.7)
  ) {
    info("risk_decision", { action, decision: "challenge" });
    const attemptId = randomUUID(),
      expiresAt = Math.min(Date.now() + 300000, policy.expiresAt);
    await db.runTransaction(async (tx) => {
      const old = await tx.get(attemptRef);
      if (old.exists && old.get("expiresAt") > Date.now()) {
        if (old.get("scope") !== scope) throw riskFailure("RISK_SCOPE_CHANGED");
        if (old.get("policy") === policy.version) return;
      }
      tx.set(attemptRef, {
        attemptId,
        scope,
        principal: riskDigest(principal),
        action,
        policy: policy.version,
        expiresAt,
        state: "issued",
        deleteAfter: Timestamp.fromMillis(expiresAt + 86400000),
      });
    });
    // Re-read the winning attempt after concurrent low-score requests.
    const issued = await attemptRef.get();
    throw new HttpsError("failed-precondition", "Xác minh để tiếp tục.", {
      reason: "CHALLENGE_REQUIRED",
      action,
      attemptId: issued.get("attemptId"),
      siteKey: policy.challengeKey,
      expiresAt: issued.get("expiresAt"),
    });
  }
  await db.runTransaction(async (tx) => {
    const [old, attempt] = await tx.getAll(grantRef, attemptRef);
    if (
      attempt.exists &&
      attempt.get("policy") === policy.version &&
      attempt.get("expiresAt") > Date.now()
    )
      throw new HttpsError("failed-precondition", "Xác minh để tiếp tục.", {
        reason: "CHALLENGE_REQUIRED",
        action,
        attemptId: attempt.get("attemptId"),
        siteKey: policy.challengeKey,
        expiresAt: attempt.get("expiresAt"),
      });
    if (
      old.exists &&
      (old.get("scope") !== scope || old.get("usedAt") !== null)
    )
      throw riskFailure("RISK_OPERATION_ALREADY_ADMITTED");
    tx.set(grantRef, {
      scope,
      principal: riskDigest(principal),
      action,
      policy: policy.version,
      expiresAt: Math.min(Date.now() + 300000, policy.expiresAt),
      usedAt: null,
      deleteAfter: Timestamp.fromMillis(now + 86400000),
    });
  });
  info("risk_decision", { action, decision: "allow" });
  return { id, scope, policy: policy.version };
}

/** Read before all transaction writes; invoke returned closure beside business writes. */
export async function readRiskGrant(
  tx: Transaction,
  admission?: RiskAdmission,
  action?: RiskAction,
): Promise<() => void> {
  if (!admission) {
    if (process.env.RISK_ADMISSION_ENABLED === "true" && action) {
      const row = await tx.get(getFirestore().doc("settings/riskAdmission")),
        policy = riskPolicySchema.safeParse(row.data());
      if (!policy.success || policy.data.expiresAt <= Date.now())
        throw riskFailure("RISK_CONFIGURATION_UNAVAILABLE");
      if (policy.data.actions[action] === "challenge")
        throw riskFailure("RISK_TOKEN_REQUIRED");
    }
    return () => {};
  }
  const db = getFirestore(),
    ref = db.doc(`riskGrants/${admission.id}`);
  const [row, settings] = await tx.getAll(
    ref,
    db.doc("settings/riskAdmission"),
  );
  const policy = riskPolicySchema.safeParse(settings.data());
  if (
    !policy.success ||
    policy.data.version !== admission.policy ||
    policy.data.expiresAt <= Date.now() ||
    policy.data.actions[row.get("action") as RiskAction] !== "challenge"
  )
    throw riskFailure("RISK_CONFIGURATION_UNAVAILABLE");
  if (
    !row.exists ||
    row.get("scope") !== admission.scope ||
    row.get("policy") !== admission.policy ||
    row.get("expiresAt") <= Date.now() ||
    row.get("usedAt") !== null
  )
    throw riskFailure("RISK_OPERATION_ALREADY_ADMITTED");
  return () => tx.update(ref, { usedAt: Date.now() });
}

/** Provider work gets one durable claim. Unknown outcomes never dispatch again. */
export async function claimRiskOperation(
  admission?: RiskAdmission,
  action?: RiskAction,
) {
  if (!admission && process.env.RISK_ADMISSION_ENABLED !== "true") return;
  await getFirestore().runTransaction(async (tx) => {
    const consume = await readRiskGrant(tx, admission, action);
    consume();
  });
}

/** Legacy creation cannot bypass an enabled current-flow policy; stored acks stay readable. */
export async function rejectLegacyRiskWrite(
  tx: Transaction,
  action: RiskAction,
) {
  if (process.env.RISK_ADMISSION_ENABLED !== "true") return;
  const row = await tx.get(getFirestore().doc("settings/riskAdmission"));
  const policy = riskPolicySchema.safeParse(row.data());
  if (!policy.success || policy.data.expiresAt <= Date.now())
    throw riskFailure("RISK_CONFIGURATION_UNAVAILABLE");
  if (policy.data.actions[action] === "challenge")
    throw new HttpsError(
      "failed-precondition",
      "Tiếp tục từ giỏ hàng để xác minh và đặt mua.",
      { reason: "RISK_CURRENT_FLOW_REQUIRED" },
    );
}

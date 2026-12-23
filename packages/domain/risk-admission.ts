import { z } from "zod";

export const riskActions = [
  "ask_model",
  "ask_web",
  "purchase_request",
  "purchase_commit",
  "guest_tracking",
] as const;
export const riskActionSchema = z.enum(riskActions);
export type RiskAction = z.infer<typeof riskActionSchema>;
export const riskMetadataSchema = z
  .object({
    operationId: z.string().uuid(),
    token: z.string().min(1).max(12000).optional(),
    attemptId: z.string().uuid().optional(),
    grantId: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
export type RiskMetadata = z.infer<typeof riskMetadataSchema>;

/** Security transport is deliberately excluded from business schemas/hashes. */
export function splitRiskTransport(value: unknown): {
  business: unknown;
  risk?: RiskMetadata;
} {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { business: value };
  const { risk, ...business } = value as Record<string, unknown>;
  return {
    business,
    ...(risk === undefined ? {} : { risk: riskMetadataSchema.parse(risk) }),
  };
}

export const riskChallengeRequiredSchema = z
  .object({
    reason: z.literal("CHALLENGE_REQUIRED"),
    action: riskActionSchema,
    attemptId: z.string().uuid(),
    siteKey: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
    expiresAt: z.number().int().positive().safe(),
  })
  .strict();
export type RiskChallengeRequired = z.infer<typeof riskChallengeRequiredSchema>;

export const riskAssessmentSchema = z
  .object({
    tokenProperties: z
      .object({
        valid: z.literal(true),
        hostname: z.string().min(1).max(253),
        action: z.string().min(1).max(100),
        createTime: z.string(),
      })
      .passthrough(),
    riskAnalysis: z
      .object({
        score: z.number().min(0).max(1),
        challenge: z
          .enum(["PASSED", "FAILED", "NOCAPTCHA", "CHALLENGE_UNSPECIFIED"])
          .optional(),
      })
      .passthrough(),
  })
  .passthrough();

export function admitRiskAssessment(
  value: unknown,
  expected: {
    action: RiskAction;
    hostnames: string[];
    now: number;
    challenge: boolean;
  },
) {
  const parsed = riskAssessmentSchema.safeParse(value);
  if (!parsed.success) throw Error("RISK_INVALID_ASSESSMENT");
  const { tokenProperties: token, riskAnalysis: risk } = parsed.data;
  const created = Date.parse(token.createTime);
  if (
    token.action !== expected.action ||
    !expected.hostnames.includes(token.hostname) ||
    !Number.isFinite(created) ||
    created > expected.now + 5000 ||
    expected.now - created > 120000
  )
    throw Error("RISK_INVALID_ASSESSMENT");
  if (expected.challenge && risk.challenge !== "PASSED")
    throw Error("RISK_CHALLENGE_NOT_PASSED");
  return risk.score;
}

export function riskActionForService(
  name: string,
  data: unknown,
): RiskAction | null {
  const action = (data as { action?: unknown } | null)?.action;
  if (name === "purchaseCheckout")
    return action === "addRequest"
      ? "purchase_request"
      : action === "commit"
        ? "purchase_commit"
        : null;
  if (name === "ask") return "ask_model";
  if (name === "askWebDiscovery") return "ask_web";
  if (name === "publicOrderTracking") return "guest_tracking";
  return null;
}

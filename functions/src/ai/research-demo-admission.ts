import { createHash } from "node:crypto";
import { z } from "zod";

// Separate, expiring recording allowance. Never changes the production ledger.
export const demoResearch = Object.freeze({
  uid: "ask-video-20261011-customer",
  approval: "ASK-REAL-APP-VIDEO-20261011-AI-v1",
  deadline: Date.parse("2026-10-12T19:45:00Z"),
  notBefore: Date.parse("2026-10-11T19:45:00Z"),
  reserveVnd: 25000,
  maxBudgetVnd: 50000,
  admissionPath: "askVideoPolicy/admission",
  discoveryPath: "askVideoPolicy/discovery",
  merchantPath: "askVideoPolicy/merchants",
  budgetPath: "askVideoBudget/ask-video-20261011",
});
const policySchema = z
  .object({
    enabled: z.literal(true),
    uid: z.literal(demoResearch.uid),
    approval: z.literal(demoResearch.approval),
    expiresAt: z.literal(demoResearch.deadline),
    maxBudgetVnd: z.literal(50000),
    pricingReviewed: z.literal("2026-10-11"),
  })
  .strict();
const ledgerSchema = z
  .object({
    approval: z.literal(demoResearch.approval),
    maxBudgetVnd: z.literal(50000),
    reservedVnd: z.number().int().nonnegative().max(50000),
    previousLedgerHash: z.string().regex(/^[a-f0-9]{64}$/),
    previousReservedVnd: z.number().int().nonnegative().safe(),
  })
  .passthrough();
export type DemoResearchAdmission = Readonly<{
  uid: string;
  policyHash: string;
  expiresAt: number;
}>;
const issued = new WeakSet<object>();
export function isDemoResearchUser(uid: string) {
  return (
    uid === demoResearch.uid &&
    process.env.GCLOUD_PROJECT === "demo-satsunicgo" &&
    process.env.FUNCTIONS_EMULATOR === "true" &&
    process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18207" &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:19207"
  );
}
export function admitDemoResearch(
  uid: string,
  policy: unknown,
  now = Date.now(),
) {
  const p = policySchema.parse(policy);
  if (
    !isDemoResearchUser(uid) ||
    !Number.isSafeInteger(now) ||
    now < demoResearch.notBefore ||
    now >= p.expiresAt
  )
    throw Error("DEMO_RESEARCH_UNAVAILABLE");
  const context: DemoResearchAdmission = Object.freeze({
    uid,
    policyHash: createHash("sha256").update(JSON.stringify(p)).digest("hex"),
    expiresAt: p.expiresAt,
  });
  issued.add(context);
  return context;
}
export function assertDemoResearch(
  context: DemoResearchAdmission,
  now = Date.now(),
) {
  if (
    !issued.has(context) ||
    !isDemoResearchUser(context.uid) ||
    !Number.isSafeInteger(now) ||
    now < demoResearch.notBefore ||
    now >= context.expiresAt ||
    context.expiresAt !== demoResearch.deadline
  )
    throw Error("DEMO_RESEARCH_UNAVAILABLE");
}
export function demoResearchReservation(
  context: DemoResearchAdmission,
  ledger: unknown,
  now = Date.now(),
) {
  assertDemoResearch(context, now);
  const p = ledgerSchema.parse(ledger);
  if (p.reservedVnd + demoResearch.reserveVnd > demoResearch.maxBudgetVnd)
    throw Error("DEMO_RESEARCH_BUDGET_EXHAUSTED");
  return p.reservedVnd + demoResearch.reserveVnd;
}

export function researchPolicyPaths(uid: string) {
  return isDemoResearchUser(uid)
    ? {
        discovery: demoResearch.discoveryPath,
        merchants: demoResearch.merchantPath,
        budget: demoResearch.budgetPath,
      }
    : {
        discovery: "settings/askWebDiscovery",
        merchants: "settings/askResearch",
        budget: "askResearchBudget/lifetime",
      };
}

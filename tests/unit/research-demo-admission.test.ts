import { demoResearchPolicyHash } from "../../functions/src/ai/research-live";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  admitDemoResearch,
  assertDemoResearch,
  demoResearch,
  demoResearchReservation,
  isDemoResearchUser,
  researchPolicyPaths,
} from "../../functions/src/ai/research-demo-admission";
import {
  geminiResearch,
  researchGeminiLimits,
} from "../../functions/src/ai/research-gemini";
import { vertexResearchTransport } from "../../functions/src/ai/research-transport";
const policy = {
  enabled: true,
  uid: demoResearch.uid,
  approval: demoResearch.approval,
  expiresAt: demoResearch.deadline,
  maxBudgetVnd: 50000,
  pricingReviewed: "2026-10-11",
};
const ledger = {
  approval: demoResearch.approval,
  maxBudgetVnd: 50000,
  reservedVnd: 0,
  previousLedgerHash: "a".repeat(64),
  previousReservedVnd: 50000,
};
beforeEach(() => {
  vi.stubEnv("GCLOUD_PROJECT", "demo-satsunicgo");
  vi.stubEnv("FUNCTIONS_EMULATOR", "true");
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:18207");
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:19207");
  vi.spyOn(Date, "now").mockReturnValue(demoResearch.notBefore + 60000);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
test("only the exact demo identity and loopback emulator pair can receive admission", () => {
  expect(isDemoResearchUser(demoResearch.uid)).toBe(true);
  expect(() => admitDemoResearch("someone-else", policy)).toThrow();
  for (const [key, value] of [
    ["GCLOUD_PROJECT", "satsunicgo"],
    ["FUNCTIONS_EMULATOR", "false"],
    ["FIRESTORE_EMULATOR_HOST", "localhost:18207"],
    ["FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9198"],
  ]) {
    vi.stubEnv(key, value);
    expect(() => admitDemoResearch(demoResearch.uid, policy)).toThrow();
    vi.unstubAllEnvs();
    vi.stubEnv("GCLOUD_PROJECT", "demo-satsunicgo");
    vi.stubEnv("FUNCTIONS_EMULATOR", "true");
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:18207");
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:19207");
  }
});
test("expiry, disabled, broadened policies and forged context fail closed", () => {
  for (const p of [
    { ...policy, enabled: false },
    { ...policy, uid: "other" },
    { ...policy, maxBudgetVnd: 50001 },
    { ...policy, expiresAt: demoResearch.deadline + 1 },
    { ...policy, endpoint: "https://example.com" },
  ])
    expect(() => admitDemoResearch(demoResearch.uid, p)).toThrow();
  expect(() =>
    admitDemoResearch(demoResearch.uid, policy, demoResearch.deadline),
  ).toThrow();
  expect(() =>
    assertDemoResearch({
      uid: demoResearch.uid,
      policyHash: "a".repeat(64),
      expiresAt: demoResearch.deadline,
    }),
  ).toThrow();
  const ctx = admitDemoResearch(demoResearch.uid, policy);
  expect(Object.isFrozen(ctx)).toBe(true);
  expect(() => assertDemoResearch(ctx, demoResearch.deadline)).toThrow();
});
test("separate allowance preserves imported reservation evidence and permits only two attempts", () => {
  const ctx = admitDemoResearch(demoResearch.uid, policy);
  expect(demoResearchReservation(ctx, ledger)).toBe(25000);
  expect(demoResearchReservation(ctx, { ...ledger, reservedVnd: 25000 })).toBe(
    50000,
  );
  for (const p of [
    { ...ledger, reservedVnd: 50000 },
    { ...ledger, reservedVnd: -1 },
    { ...ledger, maxBudgetVnd: 100000 },
    { ...ledger, previousLedgerHash: "" },
  ])
    expect(() => demoResearchReservation(ctx, p)).toThrow();
  expect(ledger.previousReservedVnd).toBe(50000);
  expect(researchPolicyPaths(demoResearch.uid).budget).toBe(
    demoResearch.budgetPath,
  );
  expect(researchPolicyPaths("other").budget).toBe(
    "askResearchBudget/lifetime",
  );
  vi.stubEnv("GCLOUD_PROJECT", "satsunicgo");
  expect(researchPolicyPaths(demoResearch.uid).budget).toBe(
    "askResearchBudget/lifetime",
  );
});
test("production pricing/default behavior remains expired without an issued demo context", async () => {
  const send = vi.fn();
  const reserve = vi.fn();
  const merchant = {
    version: 1,
    enabled: true,
    expiresAt: demoResearch.deadline,
    merchants: [
      {
        host: "www.uniqlo.com",
        market: "JP",
        kind: "retailer",
        sellerIds: ["first-party"],
      },
    ],
  };
  await expect(
    geminiResearch(
      { query: "AIRism Uniqlo", market: "JP" },
      merchant,
      reserve,
      send,
      new AbortController().signal,
    ),
  ).rejects.toThrow();
  expect(reserve).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(researchGeminiLimits.pricingExpiresAt).toBe(
    Date.parse("2026-10-09T00:00:00Z"),
  );
});
test("demo generation still reserves before count and retains unknown attempt without retry", async () => {
  const ctx = admitDemoResearch(demoResearch.uid, policy),
    steps: string[] = [];
  const merchant = {
    version: 1,
    enabled: true,
    expiresAt: demoResearch.deadline,
    merchants: [
      {
        host: "www.uniqlo.com",
        market: "JP",
        kind: "retailer",
        sellerIds: ["first-party"],
      },
    ],
  };
  await expect(
    geminiResearch(
      { query: "AIRism Uniqlo", market: "JP" },
      merchant,
      async () => {
        steps.push("reserve");
      },
      async (url) => {
        steps.push(url.endsWith(":countTokens") ? "count" : "generate");
        if (url.endsWith(":countTokens")) return { totalTokens: 200 };
        throw Error("unknown");
      },
      new AbortController().signal,
      undefined,
      ctx,
    ),
  ).rejects.toThrow("unknown");
  expect(steps).toEqual(["reserve", "count", "generate"]);
});
test("transport rejects unknown endpoint and revoked admission before network", async () => {
  const ctx = admitDemoResearch(demoResearch.uid, policy),
    network = vi.spyOn(globalThis, "fetch");
  const t = vertexResearchTransport(ctx, async () => {
    throw Error("revoked");
  });
  await expect(
    t.send(
      "https://evil.example/countTokens",
      "{}",
      new AbortController().signal,
    ),
  ).rejects.toThrow();
  await expect(
    t.send(
      "https://us-central1-aiplatform.googleapis.com/v1/projects/satsunicgo/locations/us-central1/publishers/google/models/gemini-2.5-flash-lite:countTokens",
      "{}",
      new AbortController().signal,
    ),
  ).rejects.toThrow("revoked");
  expect(network).not.toHaveBeenCalled();
});

test("demo policy readback ignores Firestore field ordering but detects changed meaning", () => {
  const settings = {
    enabled: true,
    version: 1,
    termsReviewed: true,
    expiresAt: demoResearch.deadline,
    merchantPolicyVersion: 1,
    budgetImportHash: "a".repeat(64),
  };
  const merchants = {
    version: 1,
    enabled: true,
    expiresAt: demoResearch.deadline,
    merchants: [
      {
        host: "www.uniqlo.com",
        market: "JP",
        kind: "retailer",
        sellerIds: ["first-party"],
      },
    ],
  };
  const reverse = (v: object) =>
    Object.fromEntries(Object.entries(v).reverse());
  const original = demoResearchPolicyHash(settings, merchants);
  expect(
    demoResearchPolicyHash(reverse(settings), {
      ...reverse(merchants),
      merchants: merchants.merchants.map(reverse),
    }),
  ).toBe(original);
  expect(
    demoResearchPolicyHash({ ...settings, version: 2 }, merchants),
  ).not.toBe(original);
  expect(() =>
    demoResearchPolicyHash({ ...settings, termsReviewed: false }, merchants),
  ).toThrow();
});

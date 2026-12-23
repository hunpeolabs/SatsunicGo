import { describe, expect, it } from "vitest";
import {
  admitRiskAssessment,
  riskActionForService,
  splitRiskTransport,
} from "../../packages/domain/risk-admission";
const now = Date.now(),
  expected = {
    action: "ask_model" as const,
    hostnames: ["localhost"],
    now,
    challenge: false,
  };
const assessment = () => ({
  tokenProperties: {
    valid: true,
    hostname: "localhost",
    action: "ask_model",
    createTime: new Date(now).toISOString(),
  },
  riskAnalysis: { score: 0.9, challenge: "PASSED" },
});
describe("risk provider contract", () => {
  it("accepts matching recent score and completed challenge", () => {
    expect(admitRiskAssessment(assessment(), expected)).toBe(0.9);
    expect(
      admitRiskAssessment(assessment(), { ...expected, challenge: true }),
    ).toBe(0.9);
  });
  it.each(["FAILED", "NOCAPTCHA", "CHALLENGE_UNSPECIFIED", undefined])(
    "requires actual PASSED, not %s",
    (challenge) => {
      const data = assessment();
      Object.assign(data.riskAnalysis, { challenge });
      expect(() =>
        admitRiskAssessment(data, { ...expected, challenge: true }),
      ).toThrow();
    },
  );
  it.each([
    { valid: false },
    { action: "purchase_commit" },
    { hostname: "evil.test" },
    { createTime: "unknown" },
    { createTime: new Date(now - 120001).toISOString() },
    { createTime: new Date(now + 5001).toISOString() },
  ])(
    "rejects invalid, replayed, stale or wrong-origin tokens",
    (properties) => {
      const data = assessment();
      Object.assign(data.tokenProperties, properties);
      expect(() => admitRiskAssessment(data, expected)).toThrow();
    },
  );
  it.each([undefined, null, -1, 1.1, "0.9"])(
    "rejects missing/invalid score %s",
    (score) => {
      const data = assessment();
      Object.assign(data.riskAnalysis, { score });
      expect(() => admitRiskAssessment(data, expected)).toThrow();
    },
  );
  it("removes risk metadata from business identity", () => {
    const business = {
      action: "commit",
      operationId: "12345678-1234-4234-8234-123456789012",
      recipient: "synthetic",
    };
    expect(
      splitRiskTransport({
        ...business,
        risk: { operationId: business.operationId, token: "not-logged" },
      }),
    ).toEqual({
      business,
      risk: { operationId: business.operationId, token: "not-logged" },
    });
    expect(() =>
      splitRiskTransport({ ...business, risk: { operationId: "bad" } }),
    ).toThrow();
  });
  it("limits protection to approved write/provider/guest actions", () => {
    expect(
      riskActionForService("purchaseCheckout", { action: "addRequest" }),
    ).toBe("purchase_request");
    expect(riskActionForService("purchaseCheckout", { action: "commit" })).toBe(
      "purchase_commit",
    );
    for (const action of ["preview", "status", "get", "balance"])
      expect(riskActionForService("purchaseCheckout", { action })).toBeNull();
    expect(riskActionForService("askWebDiscovery", {})).toBe("ask_web");
    expect(riskActionForService("research", {})).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fixture = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const context = new AsyncLocalStorage<boolean>();
  const rows = new Map<string, Record<string, unknown>>();
  let tail: Promise<unknown> = Promise.resolve();
  const ref = (path: string) => ({
    path,
    id: path.split("/").at(-1),
    get: async () => snapshot(path),
  });
  const snapshot = (path: string) => ({
    id: path.split("/").at(-1),
    exists: rows.has(path),
    ref: ref(path),
    get: (key: string) =>
      key
        .split(".")
        .reduce<unknown>(
          (value, part) =>
            (value as Record<string, unknown> | undefined)?.[part],
          rows.get(path),
        ),
    data: () => rows.get(path),
  });
  const db = {
    doc: ref,
    getAll: async (...refs: { path: string }[]) =>
      refs.map((ref) => snapshot(ref.path)),
    collection: (name: string) => ({
      where: (key: string, operator: string, value: unknown) => ({
        limit: (limit: number) => ({
          get: async () => ({
            docs: [...rows]
              .filter(
                ([path, data]) =>
                  path.startsWith(name + "/") &&
                  data[key] === value &&
                  operator === "==",
              )
              .slice(0, limit)
              .map(([path]) => snapshot(path)),
          }),
        }),
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => unknown) => {
      const run = tail.then(async () => {
        let written = false;
        const writes: (() => void)[] = [];
        const read = async (r: { path: string }) => {
          if (written) throw Error("read after write");
          return snapshot(r.path);
        };
        const tx = {
          get: read,
          getAll: async (...refs: { path: string }[]) =>
            Promise.all(refs.map(read)),
          set: (r: { path: string }, data: Record<string, unknown>) => {
            written = true;
            writes.push(() => rows.set(r.path, data));
          },
          update: (r: { path: string }, data: Record<string, unknown>) => {
            written = true;
            writes.push(() =>
              rows.set(r.path, { ...rows.get(r.path), ...data }),
            );
          },
        };
        const value = await context.run(true, () => fn(tx));
        writes.forEach((write) => write());
        return value;
      });
      tail = run.catch(() => {});
      return run;
    },
  };
  return {
    rows,
    db,
    inside: () => context.getStore() === true,
    credential: vi.fn(async () => ({
      access_token: "synthetic-never-printed",
    })),
  };
});
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => fixture.db,
  Timestamp: { fromMillis: (value: number) => value },
}));
vi.mock("firebase-admin/app", () => ({
  getApp: () => ({
    options: { credential: { getAccessToken: fixture.credential } },
  }),
}));
vi.mock("firebase-functions/logger", () => ({ info: vi.fn() }));
vi.mock("firebase-functions/v2/https", async (importOriginal) => ({
  ...(await importOriginal<typeof import("firebase-functions/v2/https")>()),
  onCall: (_options: unknown, handler: unknown) => handler,
}));
import {
  assessRiskToken,
  claimRiskOperation,
  prepareRiskAdmission,
  readRiskPolicy,
  riskDigest,
  riskPolicySchema,
  riskQuota,
  riskRecentId,
  rejectLegacyRiskWrite,
} from "../../functions/src/security/risk-admission";
import { riskChallenge } from "../../functions/src/security/risk-challenge";
const invokeChallenge = riskChallenge as unknown as (
  request: unknown,
) => Promise<{ grantId: string }>;
import type { RiskPolicy } from "../../functions/src/security/risk-admission";
const operationId = "12345678-1234-4234-8234-123456789012",
  principal = "user:synthetic",
  business = { text: "input-must-stay-local" };
const policy = (): RiskPolicy => ({
  version: 1,
  expiresAt: Date.now() + 600000,
  scoreKey: "score_key_12345678901234567890",
  challengeKey: "challenge_key_123456789012345",
  hostnames: ["localhost"],
  maxAssessmentsPerMinute: 50,
  maxAssessmentsPerMonth: 100,
  maxPrincipalAssessmentsPerMinute: 20,
  challengeBelow: 0.3,
  actions: {
    ask_model: "challenge",
    ask_web: "challenge",
    purchase_request: "challenge",
    purchase_commit: "challenge",
    guest_tracking: "challenge",
  },
});
const token = { operationId, token: "synthetic-google-token" };
let provider: ReturnType<typeof vi.fn>;
function providerScore(score = 0.9, challenge = "PASSED") {
  provider.mockImplementation(async () => {
    expect(fixture.inside()).toBe(false);
    return new Response(
      JSON.stringify({
        tokenProperties: {
          valid: true,
          action: "ask_model",
          hostname: "localhost",
          createTime: new Date().toISOString(),
        },
        riskAnalysis: { score, challenge },
      }),
    );
  });
}
beforeEach(() => {
  fixture.rows.clear();
  vi.stubEnv("FUNCTIONS_EMULATOR", "true");
  vi.stubEnv("RISK_ADMISSION_ENABLED", "true");
  vi.stubEnv("GCLOUD_PROJECT", "demo-satsunicgo");
  fixture.rows.set("settings/riskAdmission", policy());
  provider = vi.fn();
  vi.stubGlobal("fetch", provider);
  providerScore();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("server risk admission with serial transactional fixture", () => {
  it("blocks legacy creation only when its current flow is enforced", async () => {
    const run = () =>
      fixture.db.runTransaction((tx) =>
        rejectLegacyRiskWrite(tx as never, "purchase_request"),
      );
    await expect(run()).rejects.toHaveProperty(
      "details.reason",
      "RISK_CURRENT_FLOW_REQUIRED",
    );
    const p = policy();
    p.actions.purchase_request = "observe";
    fixture.rows.set("settings/riskAdmission", p);
    await expect(run()).resolves.toBeUndefined();
    vi.stubEnv("RISK_ADMISSION_ENABLED", "false");
    fixture.rows.clear();
    await expect(run()).resolves.toBeUndefined();
  });

  it("does no risk I/O when the environment gate is off", async () => {
    vi.stubEnv("RISK_ADMISSION_ENABLED", "false");
    expect(await readRiskPolicy()).toBeNull();
    expect(
      await prepareRiskAdmission(principal, "ask_model", business, undefined),
    ).toBeUndefined();
    expect(provider).not.toHaveBeenCalled();
    expect(fixture.rows.size).toBe(1);
  });
  it("rejects missing/expired policy and incomplete policy contracts", async () => {
    expect(
      riskPolicySchema.safeParse({
        ...policy(),
        actions: { ask_model: "challenge" },
      }).success,
    ).toBe(false);
    fixture.rows.delete("settings/riskAdmission");
    await expect(readRiskPolicy()).rejects.toHaveProperty(
      "details.reason",
      "RISK_CONFIGURATION_UNAVAILABLE",
    );
    fixture.rows.set("settings/riskAdmission", {
      ...policy(),
      expiresAt: Date.now() - 1,
    });
    await expect(readRiskPolicy()).rejects.toHaveProperty(
      "details.reason",
      "RISK_CONFIGURATION_UNAVAILABLE",
    );
  });
  it("observes without blocking on provider failure", async () => {
    const p = policy();
    p.actions.ask_model = "observe";
    fixture.rows.set("settings/riskAdmission", p);
    provider.mockRejectedValue(Error("network"));
    expect(
      await prepareRiskAdmission(principal, "ask_model", business, token),
    ).toBeUndefined();
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it("rollback to observe ignores a previously consumed enforcement grant", async () => {
    const grant = await prepareRiskAdmission(
      principal,
      "ask_model",
      business,
      token,
    );
    await claimRiskOperation(grant, "ask_model");
    const p = policy();
    p.actions.ask_model = "observe";
    fixture.rows.set("settings/riskAdmission", p);
    expect(
      await prepareRiskAdmission(principal, "ask_model", business, token),
    ).toBeUndefined();
  });
  it("requires metadata for enforced calls", async () => {
    await expect(
      prepareRiskAdmission(principal, "ask_model", business, undefined),
    ).rejects.toHaveProperty("details.reason", "RISK_CLIENT_UPDATE_REQUIRED");
    expect(provider).not.toHaveBeenCalled();
  });
  it("uses fixed provider URL and sends no business data", async () => {
    const admission = await prepareRiskAdmission(
      principal,
      "ask_model",
      business,
      token,
    );
    expect(admission).toBeDefined();
    const [url, init] = provider.mock.calls[0];
    expect(url).toBe(
      "https://recaptchaenterprise.googleapis.com/v1/projects/demo-satsunicgo/assessments",
    );
    expect(JSON.parse(init.body)).toEqual({
      event: {
        token: token.token,
        siteKey: policy().scoreKey,
        expectedAction: "ask_model",
      },
    });
    expect(init.redirect).toBe("error");
    expect(JSON.stringify([...fixture.rows])).not.toContain(business.text);
    expect(JSON.stringify([...fixture.rows])).not.toContain(token.token);
  });
  it("binds one-use grants to payload and consumes atomically", async () => {
    const grant = await prepareRiskAdmission(
      principal,
      "ask_model",
      business,
      token,
    );
    await claimRiskOperation(grant, "ask_model");
    await expect(claimRiskOperation(grant, "ask_model")).rejects.toHaveProperty(
      "details.reason",
      "RISK_OPERATION_ALREADY_ADMITTED",
    );
    await expect(
      prepareRiskAdmission(principal, "ask_model", business, token),
    ).rejects.toHaveProperty(
      "details.reason",
      "RISK_OPERATION_ALREADY_ADMITTED",
    );
    await expect(
      prepareRiskAdmission(principal, "ask_model", { text: "changed" }, token),
    ).rejects.toHaveProperty("details.reason", "RISK_SCOPE_CHANGED");
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it("allows only one concurrent consume", async () => {
    const grant = await prepareRiskAdmission(
        principal,
        "ask_model",
        business,
        token,
      ),
      results = await Promise.allSettled([
        claimRiskOperation(grant, "ask_model"),
        claimRiskOperation(grant, "ask_model"),
      ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((x) => x.status === "rejected")).toHaveLength(1);
  });
  it("returns one stable challenge under concurrent low scores and prevents a score retry bypass", async () => {
    providerScore(0.1);
    const results = await Promise.allSettled([
      prepareRiskAdmission(principal, "ask_model", business, token),
      prepareRiskAdmission(principal, "ask_model", business, token),
    ]);
    const details = results.map((result) =>
      result.status === "rejected" ? result.reason.details : null,
    );
    expect(details.every((x) => x?.reason === "CHALLENGE_REQUIRED")).toBe(true);
    expect(details[0].attemptId).toBe(details[1].attemptId);
    providerScore(0.9);
    await expect(
      prepareRiskAdmission(principal, "ask_model", business, token),
    ).rejects.toHaveProperty("details.attemptId", details[0].attemptId);
    expect(provider).toHaveBeenCalledTimes(2);
  });
  it("renews an expired unused grant but never a consumed grant", async () => {
    const grant = (await prepareRiskAdmission(
      principal,
      "ask_model",
      business,
      token,
    ))!;
    fixture.rows.get(`riskGrants/${grant.id}`)!.expiresAt = Date.now() - 1;
    const renewed = await prepareRiskAdmission(
      principal,
      "ask_model",
      business,
      token,
    );
    expect(renewed!.id).toBe(grant.id);
    expect(provider).toHaveBeenCalledTimes(2);
    await claimRiskOperation(renewed, "ask_model");
    fixture.rows.get(`riskGrants/${grant.id}`)!.expiresAt = Date.now() - 1;
    await expect(
      prepareRiskAdmission(principal, "ask_model", business, token),
    ).rejects.toHaveProperty(
      "details.reason",
      "RISK_OPERATION_ALREADY_ADMITTED",
    );
  });
  it("reduces repeat challenges after a human pass but never overrides new abuse pressure", async () => {
    fixture.rows.set(`riskGrants/${riskRecentId(principal, "ask_model")}`, {
      policy: 1,
      expiresAt: Date.now() + 600000,
    });
    providerScore(0.2);
    expect(
      await prepareRiskAdmission(principal, "ask_model", business, token),
    ).toBeDefined();
    for (let i = 0; i < 6; i++) await riskQuota(principal, policy());
    await expect(
      prepareRiskAdmission(principal, "ask_model", business, {
        ...token,
        operationId: "12345678-1234-4234-8234-123456789013",
      }),
    ).rejects.toHaveProperty("details.reason", "CHALLENGE_REQUIRED");
  });
  it("rejects policy changes at the final persistence point", async () => {
    const grant = await prepareRiskAdmission(
      principal,
      "ask_model",
      business,
      token,
    );
    fixture.rows.set("settings/riskAdmission", { ...policy(), version: 2 });
    await expect(claimRiskOperation(grant, "ask_model")).rejects.toHaveProperty(
      "details.reason",
      "RISK_CONFIGURATION_UNAVAILABLE",
    );
  });
  it("enforces monthly and minute caps before provider calls, including corrupt counters", async () => {
    const p = { ...policy(), maxAssessmentsPerMonth: 1 };
    await riskQuota(principal, p);
    await expect(riskQuota(principal, p)).rejects.toHaveProperty(
      "details.reason",
      "RISK_MONTHLY_LIMIT",
    );
    fixture.rows.clear();
    await riskQuota(principal, { ...p, maxPrincipalAssessmentsPerMinute: 1 });
    await expect(
      riskQuota(principal, { ...p, maxPrincipalAssessmentsPerMinute: 1 }),
    ).rejects.toHaveProperty("details.reason", "RISK_RATE_LIMITED");
    fixture.rows.set(
      `riskQuotas/${riskDigest(principal)}-${Math.floor(Date.now() / 60000)}`,
      { count: "unknown" },
    );
    await expect(riskQuota(principal, policy())).rejects.toHaveProperty(
      "details.reason",
      "RISK_UNAVAILABLE",
    );
    expect(provider).not.toHaveBeenCalled();
  });
  it("rejects NOCAPTCHA for mandatory challenges and oversized/error provider responses", async () => {
    providerScore(0.9, "NOCAPTCHA");
    await expect(
      assessRiskToken(
        "token",
        policy().challengeKey,
        "ask_model",
        policy(),
        true,
      ),
    ).rejects.toHaveProperty("details.reason", "RISK_CHALLENGE_UNCONFIRMED");
    provider.mockResolvedValue(new Response("x".repeat(32769)));
    await expect(
      assessRiskToken("token", policy().scoreKey, "ask_model", policy()),
    ).rejects.toHaveProperty("details.reason", "RISK_UNAVAILABLE");
    provider.mockResolvedValue(new Response("bad", { status: 500 }));
    await expect(
      assessRiskToken("token", policy().scoreKey, "ask_model", policy()),
    ).rejects.toHaveProperty("details.reason", "RISK_UNAVAILABLE");
  });
  it("accepts a human-completed challenge once, returns an idempotent ack and reduces repetition", async () => {
    providerScore(0.1);
    let attemptId = "";
    try {
      await prepareRiskAdmission(principal, "ask_model", business, token);
    } catch (error) {
      attemptId = (error as { details: { attemptId: string } }).details
        .attemptId;
    }
    const req = {
      data: { attemptId, token: "fresh-human-token" },
      auth: {
        uid: "synthetic",
        token: {
          email_verified: true,
          firebase: { sign_in_provider: "google.com" },
        },
      },
    };
    providerScore(0.9, "PASSED");
    const grant = await invokeChallenge(req);
    expect(grant.grantId).toMatch(/^[a-f0-9]{64}$/);
    expect((await invokeChallenge(req)).grantId).toBe(grant.grantId);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(
      fixture.rows.get(`riskGrants/${riskRecentId(principal, "ask_model")}`)
        ?.kind,
    ).toBe("recent-verification");
  });
  it("denies a different principal before Google and rejects a changed policy after Google", async () => {
    providerScore(0.1);
    let attemptId = "";
    try {
      await prepareRiskAdmission(principal, "ask_model", business, token);
    } catch (error) {
      attemptId = (error as { details: { attemptId: string } }).details
        .attemptId;
    }
    const req = {
      data: { attemptId, token: "fresh-human-token" },
      auth: {
        uid: "other",
        token: {
          email_verified: true,
          firebase: { sign_in_provider: "google.com" },
        },
      },
    };
    await expect(invokeChallenge(req)).rejects.toHaveProperty(
      "details.reason",
      "RISK_ATTEMPT_EXPIRED",
    );
    expect(provider).toHaveBeenCalledTimes(1);
    req.auth.uid = "synthetic";
    provider.mockImplementation(async () => {
      fixture.rows.set("settings/riskAdmission", { ...policy(), version: 2 });
      return new Response(
        JSON.stringify({
          tokenProperties: {
            valid: true,
            action: "ask_model",
            hostname: "localhost",
            createTime: new Date().toISOString(),
          },
          riskAnalysis: { score: 0.9, challenge: "PASSED" },
        }),
      );
    });
    await expect(invokeChallenge(req)).rejects.toHaveProperty(
      "details.reason",
      "RISK_ATTEMPT_EXPIRED",
    );
    expect(
      [...fixture.rows.keys()].some((path) => path.startsWith("riskGrants/")),
    ).toBe(false);
  });
});

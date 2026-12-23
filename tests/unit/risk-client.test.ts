import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelRiskVerification,
  finishRiskVerification,
  isKnownRiskRejection,
  requestRiskVerification,
  riskVerificationSnapshot,
  runWithRiskRecovery,
} from "../../src/shared/risk-client";
const challenge = () => ({
  reason: "CHALLENGE_REQUIRED" as const,
  action: "ask_model" as const,
  attemptId: "12345678-1234-4234-8234-123456789012",
  siteKey: "test_challenge_key_1234567890",
  expiresAt: Date.now() + 300000,
});
const denied = () => ({ details: challenge() });
const options = () => ({
  name: "ask",
  payload: { text: "keep", nested: { value: 1 } },
  enabled: true,
  stillCurrent: () => true,
  operationId: "12345678-1234-4234-8234-123456789013",
  token: vi.fn(async () => "score"),
  verify: vi.fn(async () => ({ grantId: "a".repeat(64) })),
});
afterEach(() => {
  cancelRiskVerification();
  vi.useRealTimers();
});
describe("adaptive risk client", () => {
  it("retains business recovery for an already consumed admission", () => {
    expect(
      isKnownRiskRejection({
        details: { reason: "RISK_OPERATION_ALREADY_ADMITTED" },
      }),
    ).toBe(false);
    expect(isKnownRiskRejection({ code: "risk/cancelled" })).toBe(true);
    expect(
      isKnownRiskRejection({ details: { reason: "RISK_UNAVAILABLE" } }),
    ).toBe(true);
    expect(isKnownRiskRejection({ details: challenge() })).toBe(true);
    expect(isKnownRiskRejection(new Error("network outcome unknown"))).toBe(
      false,
    );
  });
  it("passes untouched payload when disabled or for background guest reads", async () => {
    const o = options(),
      execute = vi.fn(async (data) => data);
    await runWithRiskRecovery({ ...o, enabled: false, execute });
    await runWithRiskRecovery({ ...o, name: "publicOrderTracking", execute });
    expect(execute.mock.calls.map((x) => x[0])).toEqual([o.payload, o.payload]);
    expect(o.token).not.toHaveBeenCalled();
  });
  it("does not open a challenge for allowed traffic", async () => {
    const o = options(),
      widget = vi.fn(),
      execute = vi.fn(async () => "ok");
    expect(
      await runWithRiskRecovery({ ...o, execute, challenge: widget }),
    ).toBe("ok");
    expect(widget).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("replays only one typed rejection with identical business data and operation", async () => {
    const o = options(),
      execute = vi
        .fn()
        .mockRejectedValueOnce(denied())
        .mockResolvedValue("done"),
      widget = vi.fn(async () => "google");
    expect(
      await runWithRiskRecovery({ ...o, execute, challenge: widget }),
    ).toBe("done");
    expect(execute).toHaveBeenCalledTimes(2);
    expect(o.verify).toHaveBeenCalledExactlyOnceWith({
      attemptId: challenge().attemptId,
      token: "google",
    });
    const first = execute.mock.calls[0][0],
      replay = execute.mock.calls[1][0];
    expect(first.risk.operationId).toBe(replay.risk.operationId);
    expect(first.text).toBe(replay.text);
    expect(first.nested).toEqual(replay.nested);
    expect(replay.risk.token).toBeUndefined();
    expect(o.payload).not.toHaveProperty("risk");
  });
  it.each([
    new Error("network unknown"),
    { details: { ...challenge(), action: "ask_web" } },
    { details: { ...challenge(), siteKey: "bad" } },
  ])("never retries ambiguous or mismatched errors", async (error) => {
    const o = options(),
      execute = vi.fn().mockRejectedValue(error),
      widget = vi.fn();
    await expect(
      runWithRiskRecovery({ ...o, execute, challenge: widget }),
    ).rejects.toBe(error);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(widget).not.toHaveBeenCalled();
  });
  it("does not retry a second typed challenge", async () => {
    const o = options(),
      execute = vi.fn().mockRejectedValue(denied()),
      widget = vi.fn(async () => "google");
    await expect(
      runWithRiskRecovery({ ...o, execute, challenge: widget }),
    ).rejects.toHaveProperty("details.reason", "CHALLENGE_REQUIRED");
    expect(execute).toHaveBeenCalledTimes(2);
    expect(widget).toHaveBeenCalledTimes(1);
  });
  it("cancellation preserves input and prevents all continuation including late callback", async () => {
    const o = options(),
      execute = vi.fn().mockRejectedValue(denied());
    const running = runWithRiskRecovery({ ...o, execute });
    const check = expect(running).rejects.toHaveProperty(
      "code",
      "risk/cancelled",
    );
    await vi.waitFor(() => expect(riskVerificationSnapshot()).not.toBeNull());
    const id = riskVerificationSnapshot()!.id;
    cancelRiskVerification();
    finishRiskVerification(id, "late");
    await check;
    expect(execute).toHaveBeenCalledTimes(1);
    expect(o.verify).not.toHaveBeenCalled();
    expect(o.payload.text).toBe("keep");
  });
  it("rejects a concurrent modal and accepts only one completion", async () => {
    const pending = requestRiskVerification(challenge()),
      id = riskVerificationSnapshot()!.id;
    await expect(requestRiskVerification(challenge())).rejects.toHaveProperty(
      "code",
      "risk/cancelled",
    );
    finishRiskVerification(id, "first");
    finishRiskVerification(id, "second");
    expect(await pending).toBe("first");
  });
  it("aborts the modal and ignores a previous generation", async () => {
    const abort = new AbortController(),
      first = requestRiskVerification(challenge(), abort.signal),
      check = expect(first).rejects.toHaveProperty("code", "risk/cancelled"),
      old = riskVerificationSnapshot()!.id;
    abort.abort();
    await check;
    const next = requestRiskVerification(challenge()),
      id = riskVerificationSnapshot()!.id;
    finishRiskVerification(old, "late");
    expect(riskVerificationSnapshot()!.id).toBe(id);
    finishRiskVerification(id, "current");
    expect(await next).toBe("current");
  });
  it("expires without replay", async () => {
    vi.useFakeTimers();
    const pending = requestRiskVerification({
      ...challenge(),
      expiresAt: Date.now() + 100,
    });
    const check = expect(pending).rejects.toHaveProperty(
      "code",
      "risk/unavailable",
    );
    await vi.advanceTimersByTimeAsync(101);
    await check;
    expect(riskVerificationSnapshot()).toBeNull();
  });
  it("does not verify or replay after context changes", async () => {
    const o = options(),
      execute = vi.fn().mockRejectedValue(denied());
    let current = true;
    const widget = vi.fn(async () => {
      current = false;
      return "google";
    });
    await expect(
      runWithRiskRecovery({
        ...o,
        execute,
        challenge: widget,
        stillCurrent: () => current,
      }),
    ).rejects.toHaveProperty("code", "risk/cancelled");
    expect(o.verify).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("checks context again after verification", async () => {
    const o = options(),
      execute = vi.fn().mockRejectedValue(denied());
    let current = true;
    const verify = vi.fn(async () => {
      current = false;
      return { grantId: "a".repeat(64) };
    });
    await expect(
      runWithRiskRecovery({
        ...o,
        execute,
        verify,
        challenge: async () => "google",
        stillCurrent: () => current,
      }),
    ).rejects.toHaveProperty("code", "risk/cancelled");
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

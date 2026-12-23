import { beforeEach, describe, expect, it, vi } from "vitest";

describe("Google popup-only login ownership", () => {
  beforeEach(() => vi.resetModules());
  async function setup() { return import("../../src/features/auth/google-popup-login"); }
  function deferred() {
    let resolve!: () => void, reject!: (error: unknown) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  }
  it("opens synchronously within click activation, closes on success and releases listeners", async () => {
    const login = await setup(), task = deferred(), listen = vi.fn();
    const stop = login.subscribeGoogleLogin(listen);
    const popup = vi.fn(() => task.promise);
    const pending = login.googlePopupLogin(popup, () => false);
    expect(popup).toHaveBeenCalledTimes(1);
    expect(login.googleLoginSnapshot()).toEqual({ open: true, busy: true, error: "" });
    task.resolve(); await pending;
    expect(login.googleLoginSnapshot()).toEqual({ open: false, busy: false, error: "" });
    stop(); listen.mockClear(); login.dismissGoogleLogin();
    expect(listen).not.toHaveBeenCalled();
  });
  it("deduplicates across all login callers, including after overlay dismissal", async () => {
    const login = await setup(), task = deferred(), popup = vi.fn(() => task.promise);
    const first = login.googlePopupLogin(popup, () => false);
    login.dismissGoogleLogin();
    expect(login.googleLoginSnapshot()).toMatchObject({ open: false, busy: true });
    const second = login.googlePopupLogin(popup, () => false);
    expect(second).toBe(first);
    expect(popup).toHaveBeenCalledTimes(1);
    task.resolve(); await first;
  });
  it.each([
    ["auth/popup-blocked", "Cho phép cửa sổ bật lên"],
    ["auth/network-request-failed", "Kiểm tra mạng"],
    ["auth/operation-not-supported-in-this-environment", "Safari"],
    ["auth/unauthorized-domain", "chưa sẵn sàng"],
    ["auth/internal-error", "Hãy thử lại"],
  ])("recovers in-place from %s without leaking provider payload", async (code, text) => {
    const login = await setup();
    const popup = vi.fn().mockRejectedValue({ code, message: "PRIVATE_PROVIDER_PAYLOAD" });
    await expect(login.googlePopupLogin(popup, () => false)).rejects.toMatchObject({ code });
    expect(login.googleLoginSnapshot().error).toContain(text);
    expect(JSON.stringify(login.googleLoginSnapshot())).not.toContain("PRIVATE_PROVIDER_PAYLOAD");
    expect(login.googleLoginSnapshot()).toMatchObject({ open: true, busy: false });
    popup.mockResolvedValue(undefined);
    await login.googlePopupLogin(popup, () => false);
    expect(popup).toHaveBeenCalledTimes(2);
    expect(login.googleLoginSnapshot().open).toBe(false);
  });
  it("hands MFA to the existing challenge without treating it as provider failure", async () => {
    const login = await setup(), challenge = { code: "auth/multi-factor-auth-required" };
    const capture = vi.fn(() => true);
    await login.googlePopupLogin(() => Promise.reject(challenge), capture);
    expect(capture).toHaveBeenCalledWith(challenge);
    expect(login.googleLoginSnapshot()).toEqual({ open: false, busy: false, error: "" });
  });
  it("handles synchronous SDK failure and permits a later click", async () => {
    const login = await setup();
    await expect(login.googlePopupLogin(() => { throw null; }, () => false)).rejects.toThrow("Chưa đăng nhập được");
    await login.googlePopupLogin(() => Promise.resolve(), () => false);
    expect(login.googleLoginSnapshot().busy).toBe(false);
  });
  it("does not reopen a dismissed dialog on a late provider failure", async () => {
    const login = await setup(), task = deferred();
    const pending = login.googlePopupLogin(() => task.promise, () => false);
    login.dismissGoogleLogin(); task.reject({ code: "auth/popup-closed-by-user" });
    await expect(pending).resolves.toBeUndefined();
    expect(login.googleLoginSnapshot()).toMatchObject({ open: false, busy: false });
  });
  it("treats closing Google as cancellation and permits a new explicit attempt", async () => {
    const login = await setup();
    const popup = vi.fn().mockRejectedValueOnce({ code: "auth/popup-closed-by-user" }).mockResolvedValueOnce(undefined);
    await login.googlePopupLogin(popup, () => false);
    expect(login.googleLoginSnapshot()).toEqual({ open: false, busy: false, error: "" });
    await login.googlePopupLogin(popup, () => false);
    expect(popup).toHaveBeenCalledTimes(2);
  });
  it("a subscriber cannot start a second provider operation while publishing progress", async () => {
    const login = await setup(), task = deferred();
    const popup = vi.fn(() => task.promise), other = vi.fn(() => Promise.resolve());
    let duplicate: Promise<void> | undefined;
    const stop = login.subscribeGoogleLogin(() => {
      if (login.googleLoginSnapshot().busy && !duplicate) {
        // Unsubscribe before requesting the shared in-flight operation.
        stop();
        duplicate = login.googlePopupLogin(other, () => false);
      }
    });
    const first = login.googlePopupLogin(popup, () => false);
    expect(duplicate).toBe(first);
    expect(other).not.toHaveBeenCalled();
    task.resolve(); await first;
  });
  it("invalid MFA recovery cannot leave the dialog busy forever", async () => {
    const login = await setup();
    await expect(login.googlePopupLogin(() => Promise.reject({ code: "auth/multi-factor-auth-required" }), () => { throw Error("invalid challenge"); })).rejects.toThrow();
    expect(login.googleLoginSnapshot()).toMatchObject({ open: true, busy: false });
  });
});

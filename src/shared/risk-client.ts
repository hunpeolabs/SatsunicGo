import {
  riskActionForService,
  riskChallengeRequiredSchema,
  type RiskAction,
  type RiskChallengeRequired,
  type RiskMetadata,
} from "../../packages/domain/risk-admission";

const riskVietnamese = () =>
  typeof document === "undefined" || document.documentElement.lang !== "en";
export const riskCancelled = () =>
  Object.assign(
    new Error(
      riskVietnamese()
        ? "Đã hủy xác minh. Thao tác chưa được tiếp tục; nội dung vẫn được giữ."
        : "Verification cancelled. Your input is still here.",
    ),
    { code: "risk/cancelled" },
  );
export const riskUnavailable = () =>
  Object.assign(
    new Error(
      riskVietnamese()
        ? "Chưa xác minh được lúc này. Nội dung vẫn được giữ; bạn có thể thử lại."
        : "Verification is unavailable. Your input is still here; you can try again.",
    ),
    { code: "risk/unavailable" },
  );
export function isRiskError(error: unknown) {
  const value = error as {
    code?: string;
    details?: { reason?: string };
  } | null;
  return (
    value?.code?.startsWith("risk/") === true ||
    value?.details?.reason?.startsWith("RISK_") === true ||
    value?.details?.reason === "CHALLENGE_REQUIRED"
  );
}
/** A consumed admission can have an existing business outcome; retain its operation. */
export function isKnownRiskRejection(error: unknown) {
  return (
    isRiskError(error) &&
    (error as { details?: { reason?: string } } | null)?.details?.reason !==
      "RISK_OPERATION_ALREADY_ADMITTED"
  );
}
type Verification = {
  id: number;
  challenge: RiskChallengeRequired;
  focusTarget?: HTMLElement | null;
};
const listeners = new Set<() => void>();
let pending: {
  state: Verification;
  resolve: (token: string) => void;
  reject: (error: Error) => void;
  cleanup: () => void;
} | null = null;
let generation = 0;
export const riskVerificationSnapshot = () => pending?.state ?? null;
export const subscribeRiskVerification = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const publish = () => listeners.forEach((listener) => listener());
export function finishRiskVerification(
  id: number,
  token?: string,
  error?: Error,
) {
  const current = pending;
  if (!current || current.state.id !== id) return;
  pending = null;
  current.cleanup();
  publish();
  if (token && !error) current.resolve(token);
  else current.reject(error ?? riskCancelled());
}
export function cancelRiskVerification() {
  if (pending) finishRiskVerification(pending.state.id);
}
export function requestRiskVerification(
  challenge: RiskChallengeRequired,
  signal?: AbortSignal,
  focusTarget?: HTMLElement | null,
): Promise<string> {
  if (pending || signal?.aborted || challenge.expiresAt <= Date.now())
    return Promise.reject(riskCancelled());
  return new Promise((resolve, reject) => {
    const id = ++generation,
      aborted = () => finishRiskVerification(id);
    const timeout = setTimeout(
      () => finishRiskVerification(id, undefined, riskUnavailable()),
      Math.min(challenge.expiresAt - Date.now(), 300000),
    );
    pending = {
      state: { id, challenge, focusTarget },
      resolve,
      reject,
      cleanup: () => {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", aborted);
      },
    };
    signal?.addEventListener("abort", aborted, { once: true });
    publish();
    if (signal?.aborted) aborted();
  });
}

type Enterprise = {
  ready: (callback: () => void) => void;
  render: (
    container: HTMLElement,
    options: { sitekey: string; size: "invisible" },
  ) => number | string;
  execute: (
    widget: number | string,
    options: { action: string },
  ) => Promise<string>;
};
let sdk: Promise<Enterprise> | undefined;
const scoreWidgets = new Map<
  string,
  Promise<{ api: Enterprise; widget: number | string }>
>();
function enterprise(): Enterprise | undefined {
  return (window as unknown as { grecaptcha?: { enterprise?: Enterprise } })
    .grecaptcha?.enterprise;
}
function bounded<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(riskUnavailable()), milliseconds);
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}
export async function riskScoreToken(key: string, action: RiskAction) {
  try {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(key ?? "")) throw riskUnavailable();
    sdk ??= new Promise<Enterprise>((resolve, reject) => {
      let script: HTMLScriptElement | undefined,
        owned = false,
        settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        script?.removeEventListener("load", loaded);
        script?.removeEventListener("error", failed);
      };
      const failed = () => {
        if (settled) return;
        settled = true;
        cleanup();
        sdk = undefined;
        if (owned) script?.remove();
        reject(riskUnavailable());
      };
      const timeout = setTimeout(failed, 10000);
      const loaded = () => {
        const api = enterprise();
        if (!api || settled) return;
        api.ready(() => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(api);
        });
      };
      if (enterprise()) {
        loaded();
        return;
      }
      script = [...document.scripts].find((element) =>
        element.src.startsWith(
          "https://www.google.com/recaptcha/enterprise.js",
        ),
      );
      if (!script) {
        script = document.createElement("script");
        script.src =
          "https://www.google.com/recaptcha/enterprise.js?render=explicit";
        script.async = true;
        owned = true;
      }
      script.addEventListener("load", loaded, { once: true });
      script.addEventListener("error", failed, { once: true });
      if (owned) document.head.append(script);
    });
    if (!scoreWidgets.has(key)) {
      const ready = sdk
        .then((api) => {
          // Public widget API also supports SDKs already loaded by Firebase App Check.
          const container = document.createElement("div");
          container.hidden = true;
          document.body.append(container);
          try {
            return {
              api,
              widget: api.render(container, {
                sitekey: key,
                size: "invisible",
              }),
            };
          } catch (error) {
            container.remove();
            throw error;
          }
        })
        .catch((error) => {
          scoreWidgets.delete(key);
          throw error;
        });
      scoreWidgets.set(key, ready);
    }
    const { api, widget } = await scoreWidgets.get(key)!;
    return bounded(api.execute(widget, { action }), 15000);
  } catch {
    throw riskUnavailable();
  }
}
const scoreToken = (action: RiskAction) =>
  riskScoreToken(import.meta.env.VITE_RISK_SCORE_SITE_KEY, action);

/** One typed rejection permits one replay; transport/network ambiguity never retries. */
export async function runWithRiskRecovery<T>(options: {
  name: string;
  payload: unknown;
  execute: (data: unknown) => Promise<T>;
  verify: (data: {
    attemptId: string;
    token: string;
  }) => Promise<{ grantId: string }>;
  stillCurrent: () => boolean;
  signal?: AbortSignal;
  interactive?: boolean;
  operationId?: string;
  token?: (action: RiskAction) => Promise<string>;
  challenge?: (
    value: RiskChallengeRequired,
    signal?: AbortSignal,
  ) => Promise<string>;
  enabled?: boolean;
}): Promise<T> {
  const action = riskActionForService(options.name, options.payload);
  if (
    !action ||
    !(options.enabled ?? import.meta.env.VITE_RISK_ADMISSION_ENABLED === "true")
  )
    return options.execute(options.payload);
  if (action === "guest_tracking" && options.interactive !== true)
    return options.execute(options.payload);
  const focusTarget =
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const business = structuredClone(options.payload) as Record<string, unknown>;
  const operationId =
    typeof business.operationId === "string"
      ? business.operationId
      : (options.operationId ?? crypto.randomUUID());
  const current = () => options.stillCurrent() && !options.signal?.aborted;
  if (!current()) throw riskCancelled();
  const risk: RiskMetadata = {
    operationId,
    token: await (options.token ?? scoreToken)(action),
  };
  if (!current()) throw riskCancelled();
  try {
    return await options.execute({ ...business, risk });
  } catch (error) {
    const details = riskChallengeRequiredSchema.safeParse(
      (error as { details?: unknown } | null)?.details,
    );
    if (!details.success || details.data.action !== action) throw error;
    if (!current()) throw riskCancelled();
    const token = await (options.challenge
      ? options.challenge(details.data, options.signal)
      : requestRiskVerification(details.data, options.signal, focusTarget));
    if (!current()) throw riskCancelled();
    const grant = await options.verify({
      attemptId: details.data.attemptId,
      token,
    });
    if (!current()) throw riskCancelled();
    if (!/^[a-f0-9]{64}$/.test(grant.grantId)) throw riskUnavailable();
    return options.execute({
      ...business,
      risk: {
        operationId,
        attemptId: details.data.attemptId,
        grantId: grant.grantId,
      } satisfies RiskMetadata,
    });
  }
}

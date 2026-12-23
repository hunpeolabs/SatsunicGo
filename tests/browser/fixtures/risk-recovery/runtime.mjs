/* Test-only browser SDK/provider transport. Never imported by application code. */
/* global window, location, crypto, URLSearchParams, queueMicrotask */
import { runWithRiskRecovery } from "/src/shared/risk-client.ts";
import { buildCheckout } from "/packages/domain/purchase-checkout.ts";
export const auth = {
    currentUser: {
      uid: "synthetic-risk-owner",
      emailVerified: true,
      displayName: "Synthetic owner",
      providerData: [{ providerId: "google.com" }],
    },
  },
  db = {},
  configured = true,
  functions = {},
  app = { options: { projectId: "demo-satsunicgo" } },
  emulatorMode = true;
const q = new URLSearchParams(location.search);
const surface = q.get("surface"),
  mode = q.get("mode");
const product = {
  title: "Synthetic headphones",
  slug: "synthetic-headphones",
  status: "published",
  market: "US",
  version: 1,
  orderable: true,
  listedPrice: 250000,
  termsVersion: "fixture-v1",
  catalogOptions: [],
};
const policy = {
  enabled: true,
  approved: true,
  version: 1,
  serviceBps: 500,
  termsVersion: "fixture-v1",
  effectiveFrom: 0,
  expiresAt: Date.now() + 3600000,
  rates: {
    USD: { numerator: 250, denominator: 1 },
    JPY: { numerator: 170, denominator: 1 },
    KRW: { numerator: 20, denominator: 1 },
  },
};
export const state = {
  calls: [],
  businessWrites: 0,
  verifies: 0,
  mode,
  acks: {},
  cart: {
    ownerId: auth.currentUser.uid,
    revision: 1,
    updatedAt: Date.now(),
    items:
      surface === "checkout"
        ? [
            {
              lineId: "11111111-1111-4111-8111-111111111111",
              productId: "synthetic-product",
              variant: "",
              quantity: 1,
            },
          ]
        : [],
  },
};
window.qaRisk = state;
export const cartValue = {
  user: auth.currentUser,
  cart: state.cart,
  loading: false,
  cached: false,
  busy: false,
  pending: false,
  online: true,
  refresh: async () => {},
  change: async () => {
    throw Error("Unexpected cart mutation");
  },
};
export const commerce = {
  user: auth.currentUser,
  conversationId: "99999999-1111-4111-8111-111111111111",
  conversation: { ownerId: auth.currentUser.uid, version: 0, turns: [] },
  restorationReady: true,
  busy: false,
  pendingOperation: null,
  draft: {},
  order: null,
  error: null,
  resolved: async () => {},
  resume: async () => {},
  setError() {},
  commandScope: () => null,
  commandIdentity: () => ({
    ownerId: auth.currentUser.uid,
    conversationId: null,
    epoch: 0,
  }),
  reviewBarrier: async () => null,
};
export const login = async () => {},
  logout = async () => {},
  sendCommand = async () => {
    throw Error("Unexpected command");
  };
export async function callService(name, data, _feedback, recovery = {}) {
  return runWithRiskRecovery({
    name,
    payload: data,
    enabled: true,
    signal: recovery.signal,
    interactive: recovery.riskInteractive,
    stillCurrent: () => true,
    token: async () =>
      mode === "auth-modal"
        ? await new Promise((resolve) => {
            state.scoreFinish = resolve;
          })
        : "synthetic-score",
    execute: async (body) => {
      const action = body.action ?? name;
      state.calls.push({
        name,
        action,
        operationId: body.operationId ?? body.risk?.operationId,
      });
      if (name === "purchaseCheckoutSetup")
        return {
          regions: [
            {
              code: "79",
              name: "TP. Hồ Chí Minh",
              communes: [{ code: "26734", name: "Phường Bến Thành" }],
            },
          ],
          shipping: null,
          shippingOrigin: "unavailable",
          pricing: policy,
          paymentCapabilities: {
            provider: "demo",
            methods: { BANK_TRANSFER: { available: true } },
          },
        };
      if (name === "purchaseCheckout" && body.action === "preview") {
        state.preview = buildCheckout({
          id: crypto.randomUUID(),
          ownerId: auth.currentUser.uid,
          now: Date.now(),
          revision: state.cart.revision,
          items: state.cart.items,
          products: { "synthetic-product": product },
          drafts: {},
          policy,
          recipient: body.recipient,
          orderIds: [crypto.randomUUID()],
          shipping: { state: "quote_required" },
        }).snapshot;
        return { ...state.preview, previewHash: "a".repeat(64) };
      }
      const operation = body.operationId ?? body.risk?.operationId;
      if (state.acks[operation]) return state.acks[operation];
      if (mode !== "allow" && !body.risk?.grantId)
        throw {
          details: {
            reason: "CHALLENGE_REQUIRED",
            action:
              name === "ask"
                ? "ask_model"
                : name === "publicOrderTracking"
                  ? "guest_tracking"
                  : action === "commit"
                    ? "purchase_commit"
                    : "purchase_request",
            attemptId: "12345678-1234-4234-8234-123456789012",
            siteKey: "synthetic_challenge_key_1234567890",
            expiresAt: Date.now() + 300000,
          },
        };
      const answer =
        name === "ask"
          ? {
              language: "vi",
              title: "Synthetic model answer",
              paragraphs: ["Câu trả lời E2E mô phỏng."],
              sourceIds: [],
              bullets: [],
              action: "none",
            }
          : name === "publicOrderTracking"
            ? {
                publicStatus: "shipping",
                observedAt: Date.now(),
                updatedAt: Date.now() - 1000,
                eta: null,
              }
            : action === "commit"
              ? {
                  id: body.previewId,
                  state: "pending",
                  total: state.preview.total,
                  provider: "demo",
                  paymentMethod: "BANK_TRANSFER",
                }
              : { id: "22222222-2222-4222-8222-222222222222" };
      state.businessWrites++;
      state.acks[operation] = answer;
      if (mode === "unknown")
        throw Error("Synthetic unknown transport outcome");
      if (mode === "admitted")
        throw Object.assign(Error("Synthetic admitted operation"), {
          code: "functions/unavailable",
          details: { reason: "RISK_OPERATION_ALREADY_ADMITTED" },
        });
      return answer;
    },
    verify: async () => {
      state.verifies++;
      if (mode === "verify-fails")
        throw Object.assign(Error("Synthetic verification unavailable"), {
          code: "risk/unavailable",
        });
      return { grantId: "a".repeat(64) };
    },
  });
}
export const snapshot = () => ({
  exists: () => false,
  data: () => undefined,
  metadata: { fromCache: false },
});
export const doc = (_db, path, id) => ({ path, id }),
  collection = (_db, path) => ({ path }),
  query = (x) => x,
  where = () => null,
  limit = () => null,
  orderBy = () => null,
  documentId = () => null,
  startAfter = () => null;
export const getDocs = async () => ({ docs: [], empty: true }),
  getDoc = async () => snapshot(),
  getDocFromServer = getDoc,
  getDocsFromServer = getDocs;
export function onSnapshot(ref, ...args) {
  const cb = args.find((x) => typeof x === "function");
  queueMicrotask(() => cb({ ...snapshot(), docs: [] }));
  return () => {};
}
export const onAuthStateChanged = (_auth, cb) => {
  queueMicrotask(() => cb(auth.currentUser));
  return () => {};
};

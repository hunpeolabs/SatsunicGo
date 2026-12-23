import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import type { CallableRequest } from "firebase-functions/v2/https";
import { satsunicgoReferenceRates as config } from "../../packages/domain/shipping-rates";

const state = vi.hoisted(() => ({
  docs: new Map<string, unknown>(),
  writes: 0,
}));
vi.mock("firebase-admin/firestore", () => {
  const doc = (path: string) => ({ path });
  const db = {
    doc,
    collection: (path: string) => ({
      doc: () => doc(`${path}/synthetic-audit`),
    }),
    runTransaction: async (run: (tx: unknown) => unknown) =>
      run({
        get: async (ref: { path: string }) => ({
          ref,
          exists: state.docs.has(ref.path),
          data: () => state.docs.get(ref.path),
        }),
        set: (ref: { path: string }, data: unknown) => {
          state.docs.set(ref.path, data);
          state.writes++;
        },
        create: (ref: { path: string }, data: unknown) => {
          state.docs.set(ref.path, data);
          state.writes++;
        },
      }),
  };
  return { getFirestore: () => db };
});
import {
  shippingRatesAdmin,
  shippingRatesAdminInput,
} from "../../functions/src/shipping-rates";

const uid = "synthetic-brand-owner";
const auth = {
  uid,
  token: {
    email_verified: true,
    auth_time: Math.floor(Date.now() / 1000),
    firebase: { sign_in_provider: "google.com", sign_in_second_factor: "totp" },
  },
};
const legacy = () => ({
  ...structuredClone(config),
  sourceLabel: config.sourceLabel.replace("Satsunicgo", "VietCargo"),
  sourceUrls: ["https://www.vietcargo.vn/bang-gia-ship-hang-tu-my/"],
});
beforeEach(() => {
  state.docs.clear();
  state.writes = 0;
  state.docs.set(`users/${uid}`, { locked: false });
  state.docs.set(`staffAccess/${uid}`, {
    active: true,
    locked: false,
    roles: ["OWNER"],
  });
  state.docs.set("settings/shippingRates", { version: 1, config: legacy() });
});
const invoke = (data: unknown) =>
  shippingRatesAdmin.run({ auth, data } as unknown as CallableRequest);

it("owner reads normalize old draft metadata without any DB write", async () => {
  await expect(invoke({ action: "read" })).resolves.toEqual({
    version: 1,
    config,
    publishedVersion: null,
  });
  expect(state.writes).toBe(0);
});
it("publish writes clean config to draft, publication and operation result", async () => {
  const data = {
    action: "publish",
    expectedVersion: 1,
    operationId: "00000000-0000-4000-8000-000000000001",
  };
  await expect(invoke(data)).resolves.toMatchObject({
    version: 2,
    config,
    publishedVersion: 2,
  });
  for (const path of [
    "settings/shippingRates",
    "shippingRatePublic/current",
    `idempotencyKeys/${uid}-${data.operationId}`,
  ])
    expect(JSON.stringify(state.docs.get(path))).not.toMatch(
      /viet[ _-]?cargo/i,
    );
});
it("legacy idempotent replay returns clean metadata without rewriting history", async () => {
  const data = {
    action: "publish",
    expectedVersion: 1,
    operationId: "00000000-0000-4000-8000-000000000002",
  };
  const stored = {
    hash: createHash("sha256")
      .update(
        JSON.stringify({
          kind: "shippingRatesAdmin",
          ...shippingRatesAdminInput.parse(data),
        }),
      )
      .digest("hex"),
    result: {
      version: Number.MAX_SAFE_INTEGER,
      config: legacy(),
      publishedVersion: Number.MAX_SAFE_INTEGER,
    },
  };
  const path = `idempotencyKeys/${uid}-${data.operationId}`;
  state.docs.set(path, stored);
  await expect(invoke(data)).resolves.toEqual({ ...stored.result, config });
  expect(state.docs.get(path)).toEqual(stored);
  expect(state.writes).toBe(0);
});
it("rejects new legacy config and revoked ownership with no DB writes", async () => {
  await expect(
    invoke({
      action: "save",
      expectedVersion: 1,
      operationId: "00000000-0000-4000-8000-000000000003",
      config: legacy(),
    }),
  ).rejects.toMatchObject({ code: "invalid-argument" });
  state.docs.set(`staffAccess/${uid}`, { active: false, roles: ["OWNER"] });
  await expect(invoke({ action: "read" })).rejects.toMatchObject({
    code: "permission-denied",
  });
  expect(state.writes).toBe(0);
});

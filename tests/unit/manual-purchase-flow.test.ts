import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

// Use the actual callable handlers and a transactional in-memory Firestore double.
// Each transaction stages writes and rejects duplicate document creation.
const memory = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const rows = new Map<string, Row>();
  const ref = (path: string) => ({
    path,
    id: path.split("/").at(-1)!,
    get: async () => snapshot(rows, path),
  });
  function snapshot(source: Map<string, Row>, path: string) {
    const value = source.get(path);
    return {
      ref: ref(path),
      id: ref(path).id,
      exists: value !== undefined,
      data: () => (value === undefined ? undefined : structuredClone(value)),
      get: (key: string) =>
        key
          .split(".")
          .reduce<unknown>(
            (data, part) => (data as Row | undefined)?.[part],
            value,
          ),
    };
  }
  const db = {
    doc: ref,
    collection: (path: string) => {
      const filters: [string, unknown][] = [];
      const query = {
        doc: () => ref(`${path}/generated-${rows.size}`),
        where: (field: string, _operator: string, value: unknown) => {
          filters.push([field, value]);
          return query;
        },
        limit: () => query,
        read: (source: Map<string, Row>) => ({
          docs: [...source.entries()]
            .filter(
              ([key, row]) =>
                key.startsWith(`${path}/`) &&
                key.split("/").length === 2 &&
                filters.every(([field, value]) => row[field] === value),
            )
            .map(([key]) => snapshot(source, key)),
        }),
      };
      return query;
    },
    runTransaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const staged = new Map(rows);
      const tx = {
        get: async (target: {
          path?: string;
          read?: (source: Map<string, Row>) => unknown;
        }) =>
          target.path ? snapshot(staged, target.path) : target.read!(staged),
        getAll: async (...targets: { path: string }[]) =>
          targets.map((target) => snapshot(staged, target.path)),
        create: (target: { path: string }, value: Row) => {
          if (staged.has(target.path)) throw Error("DUPLICATE");
          staged.set(target.path, structuredClone(value));
        },
        set: (target: { path: string }, value: Row) =>
          staged.set(target.path, structuredClone(value)),
        update: (target: { path: string }, value: Row) => {
          if (!staged.has(target.path)) throw Error("MISSING");
          staged.set(target.path, {
            ...staged.get(target.path),
            ...structuredClone(value),
          });
        },
      };
      const result = await work(tx);
      rows.clear();
      for (const [key, value] of staged) rows.set(key, value);
      return result;
    },
  };
  return { rows, db };
});
vi.mock("firebase-admin/firestore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("firebase-admin/firestore")>()),
  getFirestore: () => memory.db,
}));

import { purchaseCheckout } from "../../functions/src/purchase-checkout";
import {
  manualPurchasePayments,
  manualPurchaseSettings,
  publicPurchaseConfig,
  reportManualTransfer,
} from "../../functions/src/manual-purchase";
import { evolve } from "../../packages/domain";
import type { CheckoutSnapshot } from "../../packages/domain/purchase-checkout";

const config = {
  usdRateVnd: 25000,
  serviceFeeVnd: 324750,
  shippingPerLbVnd: 125000,
  bankName: "TEST BANK",
  bankAccount: "123456",
  bankHolder: "TEST ONLY",
  messengerUrl: "",
  zaloUrl: "",
};
const recipient = {
  recipient: "Customer",
  phone: "0900000000",
  country: "VN",
  provinceCode: "79",
  communeCode: "26734",
  province: "TP. Hồ Chí Minh",
  commune: "Phường Bến Thành",
  street: "10 đường thử",
  note: "",
};
const auth = (uid: string) => ({
  uid,
  token: { email_verified: true, firebase: { sign_in_provider: "google.com" } },
});
function request(uid: string, data: unknown) {
  return { auth: auth(uid), data } as never;
}
function put(path: string, row: Record<string, unknown>) {
  memory.rows.set(path, row);
}
function get(path: string) {
  return memory.rows.get(path);
}
function cart(uid: string) {
  put(`carts/${uid}`, {
    ownerId: uid,
    revision: 1,
    updatedAt: 1,
    items: [
      { productId: "listed", variant: "", quantity: 2, lineId: randomUUID() },
    ],
  });
}
async function checkout(uid: string) {
  await purchaseCheckout.run(
    request(uid, {
      action: "addRequest",
      operationId: randomUUID(),
      expectedRevision: 1,
      request: {
        market: "US",
        items: [
          {
            name: "Món ngoài danh mục",
            quantity: 1,
            variant: "",
            unitSourceMinor: 2000,
            unitPriceVnd: 500000,
            weightLb: 0.5,
          },
        ],
        notes: "",
      },
    }),
  );
  const preview = (await purchaseCheckout.run(
    request(uid, {
      action: "preview",
      operationId: randomUUID(),
      expectedRevision: 2,
      recipient,
    }),
  )) as CheckoutSnapshot & { previewHash: string };
  const command = {
    action: "commit",
    operationId: randomUUID(),
    previewId: preview.id,
    previewHash: preview.previewHash,
    confirmed: true,
    paymentMethod: "BANK_TRANSFER",
  };
  const ack = await purchaseCheckout.run(request(uid, command));
  expect(await purchaseCheckout.run(request(uid, command))).toEqual(ack);
  return preview;
}
beforeEach(() => {
  vi.stubEnv("FUNCTIONS_EMULATOR", "true");
  vi.stubEnv("RISK_ADMISSION_ENABLED", "false");
  memory.rows.clear();
  put("settings/manualPurchase", { config, version: 1 });
  put("settings/purchaseRegions", {
    provinces: [
      {
        code: recipient.provinceCode,
        name: recipient.province,
        communes: [{ code: recipient.communeCode, name: recipient.commune }],
      },
    ],
  });
  put("staffAccess/finance", { active: true, roles: ["FINANCE"] });
  put("staffAccess/buyer", { active: true, roles: ["BUYER"] });
  put("staffAccess/owner", { active: true, roles: ["OWNER"] });
  put("products/listed", {
    title: "Sản phẩm Mỹ",
    slug: "san-pham-my",
    status: "published",
    market: "US",
    version: 1,
    orderable: true,
    listedPrice: 250000,
    termsVersion: "v1",
    catalogOptions: [],
    weightLb: 1.25,
  });
  cart("customer");
});
afterEach(() => vi.unstubAllEnvs());

describe("manual purchase callable flow", () => {
  it("creates a pending transfer, confirms exactly once and funds buying only after staff verification", async () => {
    const preview = await checkout("customer");
    expect(preview.total).toBe(1699750);
    const status = await purchaseCheckout.run(
      request("customer", { action: "status", id: preview.id }),
    );
    expect(status).toMatchObject({
      provider: "manual",
      state: "pending",
      total: preview.total,
      paymentMethod: "BANK_TRANSFER",
      manualBank: { bankAccount: config.bankAccount },
    });
    expect(get(`carts/customer`)?.activeCheckoutId).toBe(preview.id);
    expect(preview.lines.every((line) => !get(`orders/${line.orderId}`))).toBe(
      true,
    );
    const command = {
      action: "confirm",
      id: preview.id,
      amount: preview.total,
      reference: "BANK-TRANSACTION-1",
    };
    await expect(
      manualPurchasePayments.run(request("customer", command)),
    ).rejects.toMatchObject({ code: "permission-denied" });
    await expect(
      manualPurchasePayments.run(request("buyer", command)),
    ).rejects.toMatchObject({ code: "permission-denied" });
    await expect(
      manualPurchasePayments.run(
        request("finance", { ...command, amount: preview.total - 1 }),
      ),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    await expect(
      reportManualTransfer.run(request("buyer", { id: preview.id })),
    ).rejects.toMatchObject({ code: "permission-denied" });
    const reported = await reportManualTransfer.run(
      request("customer", { id: preview.id }),
    );
    expect(reported).toMatchObject({
      state: "pending",
      transferReportedAt: expect.any(Number),
    });
    expect(
      await reportManualTransfer.run(request("customer", { id: preview.id })),
    ).toEqual(reported);
    expect(preview.lines.every((line) => !get(`orders/${line.orderId}`))).toBe(
      true,
    );
    const list = await manualPurchasePayments.run(
      request("finance", { action: "list" }),
    );
    expect(list).toMatchObject({
      rows: [{ id: preview.id, total: preview.total }],
    });
    const paid = await manualPurchasePayments.run(request("finance", command));
    expect(paid).toMatchObject({ state: "paid" });
    expect(
      await manualPurchasePayments.run(request("finance", command)),
    ).toEqual(paid);
    expect(get(`purchaseCheckouts/${preview.id}`)).toMatchObject({
      state: "paid",
      verifiedBy: "finance",
      paymentReference: command.reference,
    });
    expect(get("carts/customer")).toMatchObject({
      activeCheckoutId: null,
      items: [],
    });
    for (const line of preview.lines) {
      const order = get(`orders/${line.orderId}`)!;
      expect(order).toMatchObject({
        collected: line.total,
        paymentMethod: "BANK_TRANSFER",
        paymentStatus: "paid",
      });
      expect(
        evolve(order as never, "claimPurchase", {}, Date.now()).stage,
      ).toBe("PURCHASING");
      expect(
        get(`financialEntries/purchase-${preview.id}-${line.orderId}`),
      ).toMatchObject({
        amount: line.total,
        provider: "manual",
        verifiedBy: "finance",
      });
    }
    cart("other");
    const otherPreview = await checkout("other");
    await expect(
      manualPurchasePayments.run(
        request("finance", {
          ...command,
          id: otherPreview.id,
          amount: otherPreview.total,
        }),
      ),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(get(`purchaseCheckouts/${otherPreview.id}`)?.state).toBe("pending");
    expect(
      await manualPurchasePayments.run(
        request("finance", { action: "cancel", id: otherPreview.id }),
      ),
    ).toMatchObject({ state: "cancelled" });
    expect(get("carts/other")?.activeCheckoutId).toBeNull();
    expect(
      otherPreview.lines.every((line) => !get(`orders/${line.orderId}`)),
    ).toBe(true);
  });
  it("restricts configuration to owners and returns only public fees/chat", async () => {
    await expect(
      manualPurchaseSettings.run(
        request("finance", { action: "save", expectedVersion: 1, config }),
      ),
    ).rejects.toMatchObject({ code: "permission-denied" });
    expect(
      await manualPurchaseSettings.run(
        request("owner", {
          action: "save",
          expectedVersion: 1,
          config: { ...config, serviceFeeVnd: 300000 },
        }),
      ),
    ).toMatchObject({ version: 2 });
    await expect(
      manualPurchaseSettings.run(
        request("owner", { action: "save", expectedVersion: 1, config }),
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    const publicConfig = await publicPurchaseConfig.run({ data: {} } as never);
    expect(publicConfig).toMatchObject({
      serviceFeeVnd: 300000,
      checkoutReady: true,
    });
    expect(publicConfig).not.toHaveProperty("bankAccount");
  });
});

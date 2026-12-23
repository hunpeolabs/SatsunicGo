import { beforeAll, afterAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { deleteApp, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { CallableRequest } from "firebase-functions/v2/https";
import { purchaseUnavailableMessage } from "../../packages/domain/service-availability";
let api: typeof import("../../functions/src/index");
let purchase: typeof import("../../functions/src/purchase-checkout");
let cart: typeof import("../../functions/src/cart");
let catalog: typeof import("../../functions/src/catalog-checkout");
const recipient = {
  recipient: "Synthetic test",
  phone: "0900000000",
  country: "VN",
  provinceCode: "79",
  communeCode: "26734",
  province: "Test province",
  commune: "Test commune",
  street: "Synthetic test street",
  note: "",
};
const request = (uid: string, data: unknown, verified = true) =>
  ({
    auth: {
      uid,
      token: {
        uid,
        email_verified: verified,
        firebase: { sign_in_provider: "google.com" },
      },
    },
    data,
  }) as CallableRequest;
const sourceRequest = (market: "US" | "JP" | "KR") => ({
  market,
  items: [
    {
      name: "Synthetic test product",
      quantity: 1,
      variant: "",
      unitSourceMinor: 1000,
    },
  ],
  notes: "",
});
beforeAll(async () => {
  if (
    process.env.GCLOUD_PROJECT !== "demo-satsunicgo-us-focus-test" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18207" ||
    process.env.FUNCTIONS_EMULATOR !== "true"
  )
    throw Error(
      "Requires named isolated demo project on shared Firestore; no production access permitted",
    );
  api = await import("../../functions/src/index");
  purchase = await import("../../functions/src/purchase-checkout");
  cart = await import("../../functions/src/cart");
  catalog = await import("../../functions/src/catalog-checkout");
  const db = getFirestore();
  await db
    .doc("settings/upfrontCheckout")
    .set({
      enabled: true,
      approved: true,
      version: 1,
      serviceBps: 500,
      termsVersion: "test",
      effectiveFrom: 0,
      expiresAt: Date.now() + 3600000,
      rates: {
        USD: { numerator: 250, denominator: 1 },
        JPY: { numerator: 170, denominator: 1 },
        KRW: { numerator: 20, denominator: 1 },
      },
    });
  await db
    .doc("settings/purchaseRegions")
    .set({
      provinces: [
        {
          code: "79",
          name: recipient.province,
          communes: [{ code: "26734", name: recipient.commune }],
        },
      ],
    });
});
afterAll(async () => {
  if (api) {
    await getFirestore().terminate();
    await deleteApp(getApp());
  }
});
async function seed(market: "US" | "JP" | "KR") {
  const uid = `us-focus-${randomUUID()}`,
    productId = `us-focus-${randomUUID()}`,
    lineId = randomUUID();
  await getFirestore()
    .doc(`products/${productId}`)
    .set({
      title: "Synthetic product",
      slug: productId,
      status: "published",
      market,
      version: 1,
      orderable: true,
      listedPrice: 100000,
      termsVersion: "test",
      catalogOptions: [],
    });
  return { uid, productId, lineId };
}
it.each(["JP", "KR"] as const)(
  "rejects direct %s requests, cart merges and legacy catalog checkout without writes",
  async (market) => {
    const { uid, productId, lineId } = await seed(market);
    const operations = [
      () =>
        api.command.run(
          request(uid, {
            action: "submitRequest",
            operationId: randomUUID(),
            payload: {
              market,
              items: [{ name: "Synthetic item", quantity: 1, variant: "" }],
              notes: "",
            },
          }),
        ),
      () =>
        purchase.purchaseCheckout.run(
          request(uid, {
            action: "addRequest",
            operationId: randomUUID(),
            expectedRevision: 0,
            request: sourceRequest(market),
          }),
        ),
      () =>
        cart.cartCommand.run(
          request(uid, {
            action: "merge",
            operationId: randomUUID(),
            expectedRevision: 0,
            items: [{ productId, lineId, quantity: 1, variant: "" }],
          }),
        ),
      () =>
        catalog.catalogCheckout.run(
          request(uid, {
            operationId: randomUUID(),
            productId,
            productVersion: 1,
            quantity: 1,
            variant: "",
          }),
        ),
    ];
    for (const operation of operations)
      await expect(operation()).rejects.toMatchObject({
        code: "failed-precondition",
        message: purchaseUnavailableMessage,
      });
    expect((await getFirestore().doc(`carts/${uid}`).get()).exists).toBe(false);
    expect(
      (
        await getFirestore()
          .collection("orders")
          .where("ownerId", "==", uid)
          .get()
      ).empty,
    ).toBe(true);
  },
);
it.each(["JP", "KR"] as const)(
  "rejects restored %s cart previews and preserves removable items",
  async (market) => {
    const { uid, productId, lineId } = await seed(market);
    const saved = {
      ownerId: uid,
      revision: 1,
      updatedAt: 0,
      items: [{ productId, lineId, quantity: 1, variant: "" }],
    };
    const ref = getFirestore().doc(`carts/${uid}`);
    await ref.set(saved);
    await expect(
      purchase.purchaseCheckout.run(
        request(uid, {
          action: "preview",
          operationId: randomUUID(),
          expectedRevision: 1,
          recipient,
        }),
      ),
    ).rejects.toMatchObject({
      code: "failed-precondition",
      message: purchaseUnavailableMessage,
    });
    expect((await ref.get()).data()).toEqual(saved);
    await expect(
      cart.cartCommand.run(
        request(uid, {
          action: "remove",
          operationId: randomUUID(),
          expectedRevision: 1,
          lineId,
        }),
      ),
    ).resolves.toMatchObject({ revision: 2, items: [] });
  },
);
it("US request retries add once and completed catalog replay survives market pause", async () => {
  const { uid, productId } = await seed("US");
  const add = {
    action: "addRequest",
    operationId: randomUUID(),
    expectedRevision: 0,
    request: sourceRequest("US"),
  };
  const first = await purchase.purchaseCheckout.run(request(uid, add));
  expect(await purchase.purchaseCheckout.run(request(uid, add))).toEqual(first);
  expect(
    (await getFirestore().doc(`carts/${uid}`).get()).data()?.items,
  ).toHaveLength(1);
  const selection = {
    operationId: randomUUID(),
    productId,
    productVersion: 1,
    quantity: 1,
    variant: "",
  };
  const order = await catalog.catalogCheckout.run(request(uid, selection));
  await getFirestore().doc(`products/${productId}`).update({ market: "JP" });
  expect(await catalog.catalogCheckout.run(request(uid, selection))).toEqual(
    order,
  );
  await expect(
    catalog.catalogCheckout.run(
      request(uid, { ...selection, operationId: randomUUID() }),
    ),
  ).rejects.toMatchObject({ code: "failed-precondition" });
});
it("commit rechecks current market after an earlier US preview and preserves the cart", async () => {
  const { uid, productId, lineId } = await seed("US");
  const ref = getFirestore().doc(`carts/${uid}`);
  await ref.set({
    ownerId: uid,
    revision: 1,
    updatedAt: 0,
    items: [{ productId, lineId, quantity: 1, variant: "" }],
  });
  const input = {
    action: "preview",
    operationId: randomUUID(),
    expectedRevision: 1,
    recipient,
  };
  const preview = await purchase.purchaseCheckout.run(request(uid, input));
  await getFirestore().doc(`products/${productId}`).update({ market: "KR" });
  expect(await purchase.purchaseCheckout.run(request(uid, input))).toEqual(
    preview,
  );
  await expect(
    purchase.purchaseCheckout.run(
      request(uid, {
        action: "commit",
        operationId: randomUUID(),
        previewId: preview.id,
        previewHash: preview.previewHash,
        confirmed: true,
      }),
    ),
  ).rejects.toMatchObject({
    code: "failed-precondition",
    message: purchaseUnavailableMessage,
  });
  expect(
    (await getFirestore().doc(`purchaseCheckouts/${preview.id}`).get()).exists,
  ).toBe(false);
  expect((await ref.get()).data()?.revision).toBe(1);
});
it("unverified users still fail before new request admission", async () => {
  await expect(
    purchase.purchaseCheckout.run(
      request(
        "synthetic-unverified",
        {
          action: "addRequest",
          operationId: randomUUID(),
          expectedRevision: 0,
          request: sourceRequest("US"),
        },
        false,
      ),
    ),
  ).rejects.toMatchObject({ code: "permission-denied" });
});

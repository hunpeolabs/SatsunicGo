/* global fetch, AbortSignal */
// Scoped actual-HTTP demo checks. No seeds, settings/catalog edits, real/provider payments or cleanup.
import assert from "node:assert/strict";
import process from "node:process";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import sharp from "sharp";

if (
  process.env.CUSTOMER_PURCHASE_RUNTIME_APPROVED !==
    "CUSTOMER-PURCHASE-HARDENING-20261010" ||
  process.env.GCLOUD_PROJECT !== "demo-satsunicgo" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18207" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:19207"
)
  throw Error("EXPLICIT_SHARED_DEMO_APPROVAL_REQUIRED");
const app = initializeApp(
  { projectId: "demo-satsunicgo" },
  `customer-purchase-${randomUUID()}`,
);
const db = getFirestore(app);
const runId = `customer-hardening-${randomUUID()}`;
const report = {
  runId,
  startedAt: new Date().toISOString(),
  mode: "REAL_LOCAL_CALLABLE_HTTP",
  cases: [],
  fixtures: [],
  sourceHashes: {},
  controlsUnchanged: null,
  exclusions: [
    "No real/provider payments; synthetic local demo settlement only under explicit opt-in",
    "No global settings/catalog edits",
    "No cleanup/reset/reseed",
    "No browser UX proof",
    "No forced storage failure or cross-instance conflict proof",
  ],
};
const evidenceBase = "docs/reviews/CUSTOMER-PURCHASE-HARDENING-20261010";
const previousEvidence = `${evidenceBase}/RUNTIME-BACKEND.json`;
if (existsSync(previousEvidence)) {
  const previous = JSON.parse(readFileSync(previousEvidence, "utf8"));
  if (/^customer-hardening-[a-f0-9-]{36}$/.test(previous.runId))
    writeFileSync(
      `${evidenceBase}/RUNTIME-BACKEND-HISTORY-${previous.runId}.json`,
      `${JSON.stringify(previous, null, 2)}\n`,
    );
}
const hash = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");
const controlPaths = [
  "settings/upfrontCheckout",
  "settings/purchaseRegions",
  "settings/purchaseDemo",
  "shippingRatePublic/current",
];
async function controls() {
  return Promise.all(
    controlPaths.map(async (path) =>
      hash((await db.doc(path).get()).data() ?? null),
    ),
  );
}
const originalControls = await controls();
for (const file of [
  "functions/src/purchase-checkout.ts",
  "functions/src/purchase-images.ts",
  "functions/src/purchase-media.ts",
  "functions/src/purchase-settlement.ts",
  "functions/src/purchase-environment.ts",
  "functions/lib/functions/src/purchase-checkout.js",
  "functions/lib/functions/src/purchase-images.js",
  "functions/lib/functions/src/purchase-media.js",
  "functions/lib/functions/src/purchase-settlement.js",
  "functions/lib/functions/src/purchase-environment.js",
])
  report.sourceHashes[file] = hash(readFileSync(file, "utf8"));
async function post(url, body, token) {
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(45000),
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return response.json();
}
async function identity(label) {
  const sub = `${runId}-${label}`;
  const response = await post(
    "http://127.0.0.1:19207/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo",
    {
      requestUri: "http://localhost",
      returnSecureToken: true,
      postBody: `id_token=${encodeURIComponent(JSON.stringify({ sub, email: `${sub}@satsunicgo.example.invalid`, email_verified: true }))}&providerId=google.com`,
    },
  );
  assert.ok(
    response.idToken && response.localId,
    "Disposable demo identity failed",
  );
  report.fixtures.push({ label, uid: response.localId });
  return { uid: response.localId, token: response.idToken };
}
async function call(who, name, data) {
  return post(
    `http://127.0.0.1:15207/demo-satsunicgo/asia-southeast1/${name}`,
    { data },
    who?.token,
  );
}
function success(result) {
  assert.equal(result.error, undefined, "Callable unexpectedly rejected");
  assert.ok(result.result, "Missing callable result");
  return result.result;
}
function denied(result, code) {
  assert.equal(result.error?.status, code, "Unexpected callable error status");
  assert.equal(result.result, undefined);
}
async function check(id, label, run) {
  const started = performance.now();
  try {
    await run();
    report.cases.push({
      id,
      label,
      status: "PASS",
      durationMs: Math.round(performance.now() - started),
    });
  } catch (error) {
    report.cases.push({
      id,
      label,
      status: "FAIL",
      durationMs: Math.round(performance.now() - started),
      failure:
        error instanceof assert.AssertionError
          ? error.message.split("\n")[0]
          : (error?.name ?? "Error"),
    });
    throw Error(`CHECK_FAILED_${id}`);
  }
}
const owner = await identity("media-owner"),
  other = await identity("isolated-other"),
  racer = await identity("revision-race");
const pixels = await sharp({
  create: { width: 16, height: 16, channels: 3, background: "#163cff" },
})
  .png()
  .toBuffer();
const imageHash = createHash("sha256").update(pixels).digest("hex");
const expectedImages = [0, 1].map((itemIndex) => ({
  itemIndex,
  operationId: randomUUID(),
  hash: imageHash,
}));
const request = {
  market: "US",
  items: [
    {
      name: "Demo tai nghe hardening",
      variant: "",
      quantity: 2,
      unitSourceMinor: 100,
    },
    {
      name: "Demo bàn phím hardening",
      variant: "",
      quantity: 1,
      unitSourceMinor: 200,
    },
  ],
  notes: "Disposable local customer-hardening scenario; no payment",
};
let added, recipient;
const addCommand = {
  action: "addRequest",
  operationId: randomUUID(),
  expectedRevision: 0,
  request,
  expectedImages,
};
const upload = (who, itemIndex, overrides = {}) =>
  call(who, "purchaseDraftImage", {
    action: "upload",
    draftId: added.id,
    itemIndex,
    operationId: expectedImages[itemIndex].operationId,
    mime: "image/png",
    base64: pixels.toString("base64"),
    ...overrides,
  });
const preview = (revision) =>
  call(owner, "purchaseCheckout", {
    action: "preview",
    operationId: randomUUID(),
    expectedRevision: revision,
    recipient,
  });
async function runSyntheticMixedDemo(initialSetup) {
  const productId = process.env.CUSTOMER_PURCHASE_CATALOG_ID;
  const demo = (await db.doc("settings/purchaseDemo").get()).data();
  if (
    !productId ||
    !/^[a-zA-Z0-9_-]{1,160}$/.test(productId) ||
    initialSetup.paymentCapabilities?.provider !== "demo" ||
    demo?.enabled !== true
  ) {
    report.cases.push({
      id: "RT10-demo-prerequisite",
      status: "BLOCKED",
      label:
        "Synthetic demo requires explicit catalog fixture and existing demo-only capability; no settings changed",
    });
    return;
  }
  const productRef = db.doc(`products/${productId}`);
  const product = (await productRef.get()).data();
  assert.ok(
    product?.status === "published" &&
      product.orderable === true &&
      Number.isSafeInteger(product.listedPrice) &&
      product.listedPrice > 0,
    "Named public catalog fixture must be orderable",
  );
  const productHash = hash(product);
  const variant = product.catalogOptions?.[0] ?? "";
  let reviewed, commitCommand, committed;
  await check(
    "RT10-mixed-preview",
    "Real mixed catalog qty3 plus retained custom qty2 preview and stale-preview rejection",
    async () => {
      const cart = (await db.doc(`carts/${owner.uid}`).get()).data();
      const merged = success(
        await call(owner, "cartCommand", {
          action: "merge",
          operationId: randomUUID(),
          expectedRevision: cart.revision,
          items: [{ lineId: randomUUID(), productId, variant, quantity: 3 }],
        }),
      );
      assert.equal(merged.items.length, 2);
      const stale = success(await preview(merged.revision));
      const catalogLine = merged.items.find((i) => i.productId === productId);
      const changed = success(
        await call(owner, "cartCommand", {
          action: "quantity",
          operationId: randomUUID(),
          expectedRevision: merged.revision,
          lineId: catalogLine.lineId,
          quantity: 2,
        }),
      );
      denied(
        await call(owner, "purchaseCheckout", {
          action: "commit",
          operationId: randomUUID(),
          previewId: stale.id,
          previewHash: stale.previewHash,
          confirmed: true,
          paymentMethod: "BANK_TRANSFER",
        }),
        "ABORTED",
      );
      assert.equal(
        (await db.doc(`carts/${owner.uid}`).get()).data().activeCheckoutId,
        undefined,
      );
      const restored = success(
        await call(owner, "cartCommand", {
          action: "quantity",
          operationId: randomUUID(),
          expectedRevision: changed.revision,
          lineId: catalogLine.lineId,
          quantity: 3,
        }),
      );
      reviewed = success(await preview(restored.revision));
      assert.equal(reviewed.lines.length, 2);
      const listed = reviewed.lines.find((i) => i.kind === "catalog"),
        custom = reviewed.lines.find((i) => i.kind === "custom");
      assert.equal(listed.quantity, 3);
      assert.equal(listed.variant, variant);
      assert.equal(listed.productVersion, product.version);
      assert.equal(listed.total, product.listedPrice * 3);
      assert.equal(custom.quantity, 2);
      assert.equal(custom.itemIndex, 0);
      assert.equal(custom.draftId, added.id);
      assert.equal(reviewed.total, listed.total + custom.total);
    },
  );
  await check(
    "RT10-demo-commit",
    "Demo-only mixed commit acknowledgement, replay and one authoritative hold",
    async () => {
      // Guard immediately before admitted commit; never admit sandbox/provider capability.
      const freshSetup = success(
        await call(owner, "purchaseCheckoutSetup", {}),
      );
      assert.equal(
        freshSetup.paymentCapabilities?.provider,
        "demo",
        "No SePay/provider commit allowed",
      );
      assert.equal(
        (await db.doc("settings/purchaseDemo").get()).data()?.enabled,
        true,
      );
      commitCommand = {
        action: "commit",
        operationId: randomUUID(),
        previewId: reviewed.id,
        previewHash: reviewed.previewHash,
        confirmed: true,
        paymentMethod: "BANK_TRANSFER",
      };
      committed = success(await call(owner, "purchaseCheckout", commitCommand));
      assert.equal(
        committed.provider,
        "demo",
        "No provider settlement allowed",
      );
      assert.equal(committed.state, "pending");
      assert.equal(committed.id, reviewed.id);
      assert.equal(committed.total, reviewed.total);
      assert.deepEqual(
        success(await call(owner, "purchaseCheckout", commitCommand)),
        committed,
      );
      const stored = (
        await db.doc(`purchaseCheckouts/${committed.id}`).get()
      ).data();
      assert.equal(stored.provider, "demo");
      assert.equal(stored.lines.length, 2);
      assert.equal(stored.total, reviewed.total);
      assert.equal(
        (await db.doc(`carts/${owner.uid}`).get()).data().activeCheckoutId,
        committed.id,
      );
      assert.equal(
        (await db.collection("orders").where("ownerId", "==", owner.uid).get())
          .size,
        0,
      );
      denied(
        await call(other, "purchaseCheckout", {
          action: "status",
          id: committed.id,
        }),
        "PERMISSION_DENIED",
      );
      denied(
        await call(other, "purchaseDemoPayment", {
          id: committed.id,
          outcome: "paid",
        }),
        "PERMISSION_DENIED",
      );
      report.fixtures.push({
        label: "mixed-demo-checkout",
        checkoutId: committed.id,
        catalogProductId: productId,
        catalogVersion: product.version,
        orderIds: reviewed.lines.map((i) => i.orderId),
      });
    },
  );
  await check(
    "RT10-demo-unknown",
    "Synthetic demo unknown retains hold, cannot cancel or mutate cart",
    async () => {
      const stored = (
        await db.doc(`purchaseCheckouts/${committed.id}`).get()
      ).data();
      assert.equal(stored.provider, "demo");
      assert.equal(
        success(
          await call(owner, "purchaseDemoPayment", {
            id: committed.id,
            outcome: "unknown",
          }),
        ).state,
        "unknown",
      );
      assert.equal(
        success(
          await call(owner, "purchaseCheckout", {
            action: "status",
            id: committed.id,
          }),
        ).state,
        "unknown",
      );
      denied(
        await call(owner, "purchaseDemoPayment", {
          id: committed.id,
          outcome: "cancelled",
        }),
        "FAILED_PRECONDITION",
      );
      const cart = (await db.doc(`carts/${owner.uid}`).get()).data();
      assert.equal(cart.activeCheckoutId, committed.id);
      denied(
        await call(owner, "cartCommand", {
          action: "remove",
          operationId: randomUUID(),
          expectedRevision: cart.revision,
          lineId: cart.items[0].lineId,
        }),
        "FAILED_PRECONDITION",
      );
      assert.deepEqual((await db.doc(`carts/${owner.uid}`).get()).data(), cart);
    },
  );
  await check(
    "RT10-demo-paid",
    "Synthetic local demo paid allocation, exact lines/amounts/media and idempotent replay",
    async () => {
      const before = (
        await db.doc(`purchaseCheckouts/${committed.id}`).get()
      ).data();
      assert.equal(before.provider, "demo");
      const paid = success(
        await call(owner, "purchaseDemoPayment", {
          id: committed.id,
          outcome: "paid",
        }),
      );
      assert.equal(paid.state, "paid");
      const receipt = (
        await db.doc(`purchaseReceipts/${paid.receiptId}`).get()
      ).data();
      assert.equal(receipt.ownerId, owner.uid);
      assert.equal(receipt.provider, "demo");
      assert.equal(receipt.total, reviewed.total);
      assert.equal(receipt.lines.length, 2);
      const financialIds = [];
      for (const line of reviewed.lines) {
        const order = (await db.doc(`orders/${line.orderId}`).get()).data();
        assert.equal(order.ownerId, owner.uid);
        assert.equal(order.checkoutId, committed.id);
        assert.equal(order.collected, line.total);
        assert.equal(order.items[0].quantity, line.quantity);
        assert.equal(
          (await db.doc(`orderRecipients/${line.orderId}`).get()).data()
            .ownerId,
          owner.uid,
        );
        const financialId = `purchase-${committed.id}-${line.orderId}`;
        financialIds.push(financialId);
        const financial = (
          await db.doc(`financialEntries/${financialId}`).get()
        ).data();
        assert.equal(financial.amount, line.total);
        assert.equal(financial.provider, "demo");
        assert.equal(financial.ownerId, owner.uid);
        if (line.kind === "custom")
          assert.equal(
            (
              await db
                .collection("orderMedia")
                .where("orderId", "==", line.orderId)
                .get()
            ).size,
            1,
          );
      }
      const evidence = (
        await db.doc(`purchasePaymentEvidence/DEMO-${committed.id}`).get()
      ).data();
      assert.equal(evidence.amount, reviewed.total);
      assert.equal(evidence.provider, "demo");
      const cart = (await db.doc(`carts/${owner.uid}`).get()).data();
      assert.equal(cart.items.length, 0);
      assert.equal(cart.activeCheckoutId, null);
      const paidSnapshot = (
        await db.doc(`purchaseCheckouts/${committed.id}`).get()
      ).data();
      assert.deepEqual(
        success(
          await call(owner, "purchaseDemoPayment", {
            id: committed.id,
            outcome: "paid",
          }),
        ),
        paid,
      );
      assert.deepEqual(
        success(await call(owner, "purchaseCheckout", commitCommand)),
        committed,
      ); // Original commit receipt remains pending acknowledgement; status is current authority.
      assert.equal(
        success(
          await call(owner, "purchaseCheckout", {
            action: "status",
            id: committed.id,
          }),
        ).state,
        "paid",
      );
      assert.deepEqual(
        (await db.doc(`purchaseCheckouts/${committed.id}`).get()).data(),
        paidSnapshot,
      );
      assert.deepEqual((await db.doc(`carts/${owner.uid}`).get()).data(), cart);
      assert.equal(
        (await db.collection("orders").where("ownerId", "==", owner.uid).get())
          .size,
        2,
      );
      assert.equal(
        (
          await db
            .collection("financialEntries")
            .where("ownerId", "==", owner.uid)
            .get()
        ).size,
        2,
      );
      assert.equal(
        (
          await db
            .collection("purchaseReceipts")
            .where("ownerId", "==", owner.uid)
            .get()
        ).size,
        1,
      );
      assert.equal(hash((await productRef.get()).data()), productHash);
      report.fixtures.push({
        label: "synthetic-demo-receipt",
        receiptId: paid.receiptId,
        evidenceId: `DEMO-${committed.id}`,
        financialIds,
      });
    },
  );
}
let failed = false;
try {
  await check(
    "RT09-unauth",
    "Unauthenticated checkout and media denied",
    async () => {
      denied(await call(null, "purchaseCheckoutSetup", {}), "UNAUTHENTICATED");
      denied(
        await call(null, "purchaseDraftImage", {
          action: "read",
          draftId: randomUUID(),
          itemIndex: 0,
        }),
        "UNAUTHENTICATED",
      );
    },
  );
  const setup = success(await call(owner, "purchaseCheckoutSetup", {}));
  const currentPricing = (
    await db.doc("settings/upfrontCheckout").get()
  ).data();
  report.prerequisites = {
    pricingAvailable: Boolean(setup.pricing),
    regionCount: Array.isArray(setup.regions) ? setup.regions.length : 0,
    firstRegionHasCommune: Boolean(setup.regions?.[0]?.communes?.[0]),
    pricingExpiresAt:
      typeof currentPricing?.expiresAt === "number"
        ? currentPricing.expiresAt
        : null,
    pricingExpired:
      typeof currentPricing?.expiresAt === "number"
        ? currentPricing.expiresAt <= Date.now()
        : null,
    pricingEnabled: currentPricing?.enabled === true,
    pricingApproved: currentPricing?.approved === true,
  };
  await check(
    "RT-setup-readonly",
    "Repeated authenticated setup reads are stable and create no cart",
    async () => {
      assert.deepEqual(
        success(await call(owner, "purchaseCheckoutSetup", {})),
        setup,
      );
      assert.equal((await db.doc(`carts/${owner.uid}`).get()).exists, false);
    },
  );
  if (!setup.pricing || !setup.regions?.[0]?.communes?.[0]) {
    report.cases.push({
      id: "RT-prerequisites",
      status: "BLOCKED",
      label: "Existing pricing/region config unavailable; no settings changed",
    });
    if (!setup.pricing)
      await check(
        "RT-pricing-denial",
        "Unavailable pricing rejects addRequest and same-operation retry without draft/cart/receipt",
        async () => {
          const before = await db.doc(`carts/${owner.uid}`).get();
          assert.equal(before.exists, false);
          denied(
            await call(owner, "purchaseCheckout", addCommand),
            "FAILED_PRECONDITION",
          );
          denied(
            await call(owner, "purchaseCheckout", addCommand),
            "FAILED_PRECONDITION",
          );
          assert.equal(
            (await db.doc(`carts/${owner.uid}`).get()).exists,
            false,
          );
          assert.equal(
            (
              await db
                .doc(
                  `idempotencyKeys/purchase-${owner.uid}-${addCommand.operationId}`,
                )
                .get()
            ).exists,
            false,
          );
        },
      );
    await check(
      "RT-pricing-no-side-effects",
      "Denied request leaves unique owner's drafts and cart absent",
      async () => {
        assert.equal((await db.doc(`carts/${owner.uid}`).get()).exists, false);
        assert.equal(
          (
            await db
              .collection("purchaseDrafts")
              .where("ownerId", "==", owner.uid)
              .get()
          ).size,
          0,
        );
      },
    );
    for (const id of [
      "RT03-contract",
      "RT03-first-gap",
      "RT09-owner",
      "RT04-mismatch",
      "RT04-partial",
      "RT05-remove",
      "RT09-stale",
      "RT09-real-race",
    ])
      report.cases.push({
        id,
        status: "NOT_RUN",
        label:
          "Requires existing valid pricing and recipient directory; no settings changed",
      });
    await check(
      "RT-invalid-declaration",
      "Malformed media declaration rejects before unavailable-pricing check",
      async () => {
        denied(
          await call(owner, "purchaseCheckout", {
            ...addCommand,
            expectedImages: [{ ...expectedImages[0], hash: "invalid" }],
          }),
          "INVALID_ARGUMENT",
        );
      },
    );
    await check(
      "RT09-missing-owner-resources",
      "Missing foreign media/checkout does not expose data",
      async () => {
        denied(
          await call(other, "purchaseDraftImage", {
            action: "read",
            draftId: randomUUID(),
            itemIndex: 0,
          }),
          "PERMISSION_DENIED",
        );
        denied(
          await call(other, "purchaseCheckout", {
            action: "status",
            id: randomUUID(),
          }),
          "PERMISSION_DENIED",
        );
      },
    );
  } else {
    const province = setup.regions[0],
      commune = province.communes[0];
    recipient = {
      recipient: "Khách kiểm thử demo",
      phone: "0900000000",
      country: "VN",
      provinceCode: province.code,
      communeCode: commune.code,
      province: province.name,
      commune: commune.name,
      street: "Số 10 đường kiểm thử demo",
      note: "Disposable demo only",
    };
    await check(
      "RT03-contract",
      "Loaded callable atomically declares expected media before first reserve",
      async () => {
        added = success(await call(owner, "purchaseCheckout", addCommand));
        report.fixtures.push({
          label: "media-draft",
          draftId: added.id,
          addOperationId: addCommand.operationId,
          uploadOperationIds: expectedImages.map((i) => i.operationId),
        });
        const stored = (
          await db.doc(`purchaseDrafts/${added.id}`).get()
        ).data();
        assert.equal(stored.ownerId, owner.uid);
        assert.equal(stored.mediaContractVersion, 1);
        assert.deepEqual(stored.expectedImages, expectedImages);
        assert.equal(stored.images, undefined);
        assert.deepEqual(
          success(await call(owner, "purchaseCheckout", addCommand)),
          added,
        );
        denied(
          await call(owner, "purchaseCheckout", {
            ...addCommand,
            expectedImages: [],
          }),
          "ALREADY_EXISTS",
        );
      },
    );
    await check(
      "RT03-first-gap",
      "Missing first reservation blocks real preview and fresh commit without hold",
      async () => {
        denied(await preview(1), "FAILED_PRECONDITION");
        denied(
          await call(owner, "purchaseCheckout", {
            action: "commit",
            operationId: randomUUID(),
            previewId: randomUUID(),
            previewHash: "a".repeat(64),
            confirmed: true,
          }),
          "FAILED_PRECONDITION",
        );
        assert.equal(
          (await db.doc(`carts/${owner.uid}`).get()).data().activeCheckoutId,
          undefined,
        );
      },
    );
    await check(
      "RT09-owner",
      "Different owner cannot read/upload draft; attempted mutation leaves original unchanged",
      async () => {
        const before = hash(
          (await db.doc(`purchaseDrafts/${added.id}`).get()).data(),
        );
        denied(await upload(other, 0), "PERMISSION_DENIED");
        denied(
          await call(other, "purchaseDraftImage", {
            action: "read",
            draftId: added.id,
            itemIndex: 0,
          }),
          "PERMISSION_DENIED",
        );
        assert.equal(
          hash((await db.doc(`purchaseDrafts/${added.id}`).get()).data()),
          before,
        );
      },
    );
    await check(
      "RT04-mismatch",
      "Wrong operation/index/content rejected before reservation",
      async () => {
        denied(
          await upload(owner, 0, { operationId: randomUUID() }),
          "FAILED_PRECONDITION",
        );
        denied(await upload(owner, 0, { itemIndex: 1 }), "FAILED_PRECONDITION");
        const wrong = await sharp({
          create: { width: 16, height: 16, channels: 3, background: "#ffffff" },
        })
          .png()
          .toBuffer();
        denied(
          await upload(owner, 0, { base64: wrong.toString("base64") }),
          "FAILED_PRECONDITION",
        );
        assert.equal(
          (await db.doc(`purchaseDrafts/${added.id}`).get()).data().images,
          undefined,
        );
      },
    );
    await check(
      "RT04-partial",
      "Original-image retry stable; second missing image still blocks",
      async () => {
        const first = success(await upload(owner, 0));
        assert.deepEqual(success(await upload(owner, 0)), first);
        assert.equal(
          (await db.doc(`carts/${owner.uid}`).get()).data().revision,
          2,
        );
        assert.equal(
          (await db.doc(`purchaseDrafts/${added.id}`).get()).data().images
            .length,
          1,
        );
        denied(await preview(2), "FAILED_PRECONDITION");
        const read = success(
          await call(owner, "purchaseDraftImage", {
            action: "read",
            draftId: added.id,
            itemIndex: 0,
          }),
        );
        assert.equal(read.mime, "image/jpeg");
        assert.ok(read.base64.length > 0);
      },
    );
    await check(
      "RT05-remove",
      "Removing broken row permits retained-row real preview and prevents removed-row upload",
      async () => {
        const brokenLine = added.cart.items.find(
          (i) => i.custom.itemIndex === 1,
        );
        const updated = success(
          await call(owner, "cartCommand", {
            action: "remove",
            operationId: randomUUID(),
            expectedRevision: 2,
            lineId: brokenLine.lineId,
          }),
        );
        assert.equal(updated.items.length, 1);
        assert.equal(updated.revision, 3);
        denied(await upload(owner, 1), "FAILED_PRECONDITION");
        const reviewed = success(await preview(3));
        assert.equal(reviewed.lines.length, 1);
        assert.equal(reviewed.lines[0].itemIndex, 0);
        assert.equal(reviewed.lines[0].quantity, 2);
        const persisted = (
          await db.doc(`purchasePreviews/${reviewed.id}`).get()
        ).data();
        assert.equal(persisted.ownerId, owner.uid);
        assert.equal(persisted.lines.length, 1);
        report.fixtures.push({
          label: "retained-preview",
          previewId: reviewed.id,
        });
        denied(
          await call(other, "purchaseCheckout", {
            action: "status",
            id: reviewed.id,
          }),
          "PERMISSION_DENIED",
        );
        assert.equal(
          (await db.doc(`carts/${owner.uid}`).get()).data().activeCheckoutId,
          undefined,
        );
      },
    );
    await check(
      "RT09-stale",
      "Stale cart revision rejects and preserves retained row",
      async () => {
        const current = (await db.doc(`carts/${owner.uid}`).get()).data();
        denied(
          await call(owner, "cartCommand", {
            action: "quantity",
            operationId: randomUUID(),
            expectedRevision: 1,
            lineId: current.items[0].lineId,
            quantity: 9,
          }),
          "ABORTED",
        );
        assert.deepEqual(
          (await db.doc(`carts/${owner.uid}`).get()).data(),
          current,
        );
      },
    );
    await check(
      "RT09-real-race",
      "Concurrent same-revision add commands admit exactly one unique draft",
      async () => {
        const commands = [0, 1].map(() => ({
          action: "addRequest",
          operationId: randomUUID(),
          expectedRevision: 0,
          request: { ...request, items: [request.items[0]] },
          expectedImages: [],
        }));
        const answers = await Promise.all(
          commands.map((command) => call(racer, "purchaseCheckout", command)),
        );
        assert.equal(answers.filter((r) => r.result).length, 1);
        assert.equal(
          answers.filter((r) => r.error?.status === "ABORTED").length,
          1,
        );
        const winner = answers.find((r) => r.result).result;
        const stored = (
          await db.doc(`purchaseDrafts/${winner.id}`).get()
        ).data();
        assert.equal(stored.mediaContractVersion, 1);
        assert.deepEqual(stored.expectedImages, []);
        const cart = (await db.doc(`carts/${racer.uid}`).get()).data();
        assert.equal(cart.revision, 1);
        assert.equal(cart.items.length, 1);
        report.fixtures.push({
          label: "revision-winner-draft",
          draftId: winner.id,
        });
      },
    );
    if (process.env.CUSTOMER_PURCHASE_SYNTHETIC_PAYMENT === "demo-only")
      await runSyntheticMixedDemo(setup);
  }
} catch {
  failed = true;
} finally {
  report.controlsUnchanged =
    JSON.stringify(originalControls) === JSON.stringify(await controls());
  if (!report.controlsUnchanged) {
    report.cases.push({
      id: "controls",
      status: "FAIL",
      label:
        "Global control hashes changed during run; ownership must be investigated",
    });
    failed = true;
  }
  report.finishedAt = new Date().toISOString();
  report.status = failed
    ? "FAIL"
    : report.cases.some((c) => c.status === "BLOCKED")
      ? "BLOCKED"
      : "PASS";
  writeFileSync(
    `${evidenceBase}/RUNTIME-BACKEND.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  );
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await deleteApp(app);
  if (failed) process.exitCode = 1;
}

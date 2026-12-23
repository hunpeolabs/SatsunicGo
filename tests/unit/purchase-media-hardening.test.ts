import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import type { CallableRequest } from "firebase-functions/v2/https";
import { expectedPurchaseImagesSchema } from "../../packages/domain/purchase-checkout";
import { assertPurchaseMediaComplete } from "../../functions/src/purchase-media";

const fake = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  const save = vi.fn(async (): Promise<void> => undefined);
  const doc = (path: string) => ({ path });
  const snap = (ref: { path: string }) => ({
    ref,
    exists: docs.has(ref.path),
    data: () =>
      docs.has(ref.path) ? structuredClone(docs.get(ref.path)) : undefined,
  });
  const db = {
    doc,
    runTransaction: async (run: (tx: unknown) => Promise<unknown>) => {
      const writes: (() => void)[] = [];
      const tx = {
        get: async (ref: { path: string }) => snap(ref),
        getAll: async (...refs: { path: string }[]) => refs.map(snap),
        create: (ref: { path: string }, value: Record<string, unknown>) =>
          writes.push(() => {
            if (docs.has(ref.path)) throw Error("already exists");
            docs.set(ref.path, structuredClone(value));
          }),
        set: (ref: { path: string }, value: Record<string, unknown>) =>
          writes.push(() => docs.set(ref.path, structuredClone(value))),
        update: (ref: { path: string }, value: Record<string, unknown>) =>
          writes.push(() =>
            docs.set(ref.path, {
              ...docs.get(ref.path),
              ...structuredClone(value),
            }),
          ),
      };
      const result = await run(tx);
      writes.forEach((write) => write());
      return result;
    },
  };
  return { docs, save, db };
});
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => fake.db }));
vi.mock("firebase-admin/storage", () => ({
  getStorage: () => ({ bucket: () => ({ file: () => ({ save: fake.save }) }) }),
}));
vi.mock("../../functions/src/payments/sepay-sandbox", () => ({
  sandboxPaymentReady: () => false,
  sepaySecrets: [],
}));
vi.mock("../../functions/src/purchase-settlement", () => ({
  applyDemoSettlement: vi.fn(),
}));
vi.mock("../../functions/src/purchase-environment", () => ({
  purchaseDemoEnvironment: () => true,
}));
import { purchaseCheckout } from "../../functions/src/purchase-checkout";
import { purchaseDraftImage } from "../../functions/src/purchase-images";
const uid = "media-owner";
const bytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==",
  "base64",
);
const digest = createHash("sha256").update(bytes).digest("hex");
const recipient = {
  recipient: "Khách thử",
  phone: "0900000000",
  country: "VN",
  provinceCode: "01",
  communeCode: "00001",
  province: "Tỉnh thử",
  commune: "Phường thử",
  street: "Số 10 đường thử",
  note: "",
};
const req = (data: unknown, owner = uid) =>
  ({
    data,
    auth: {
      uid: owner,
      token: {
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
      },
    },
  }) as CallableRequest;
async function add(
  images = [{ itemIndex: 0, operationId: randomUUID(), hash: digest }],
  items = [
    { name: "Tai nghe", quantity: 1, variant: "", unitSourceMinor: 100 },
  ],
) {
  const command = {
    action: "addRequest",
    operationId: randomUUID(),
    expectedRevision: 0,
    request: {
      market: "US",
      items: items.map((item) => ({
        ...item,
        weightLb: 1,
        unitPriceVnd: item.unitSourceMinor * 250,
      })),
      notes: "",
    },
    expectedImages: images,
  };
  const result = (await purchaseCheckout.run(req(command))) as {
    id: string;
    cart: { revision: number };
  };
  return { command, ...result, image: images[0] };
}
function upload(
  draft: Awaited<ReturnType<typeof add>>,
  owner = uid,
  overrides = {},
) {
  return purchaseDraftImage.run(
    req(
      {
        action: "upload",
        draftId: draft.id,
        itemIndex: 0,
        operationId: draft.image.operationId,
        mime: "image/png",
        base64: bytes.toString("base64"),
        ...overrides,
      },
      owner,
    ),
  );
}
function preview(revision: number) {
  return purchaseCheckout.run(
    req({
      action: "preview",
      operationId: randomUUID(),
      expectedRevision: revision,
      recipient,
    }),
  );
}
beforeEach(() => {
  fake.docs.clear();
  fake.save.mockReset();
  fake.save.mockResolvedValue(undefined);
  fake.docs.set("settings/upfrontCheckout", {
    enabled: true,
    approved: true,
    version: 1,
    serviceBps: 500,
    termsVersion: "v1",
    effectiveFrom: 0,
    expiresAt: Date.now() + 3600000,
    rates: {
      USD: { numerator: 250, denominator: 1 },
      JPY: { numerator: 170, denominator: 1 },
      KRW: { numerator: 20, denominator: 1 },
    },
  });
  fake.docs.set("settings/purchaseRegions", {
    provinces: [
      {
        code: "01",
        name: "Tỉnh thử",
        communes: [{ code: "00001", name: "Phường thử" }],
      },
    ],
  });
  fake.docs.set("settings/manualPurchase", {
    version: 1,
    config: {
      usdRateVnd: 25000,
      serviceFeeVnd: 324750,
      shippingPerLbVnd: 125000,
      bankName: "TEST BANK",
      bankAccount: "123456",
      bankHolder: "TEST ONLY",
      messengerUrl: "",
      zaloUrl: "",
    },
  });
});
describe("Expected purchase media authoritative callable flow (mocked Firestore/Storage)", () => {
  it("declares before first reserve, rejects second-tab preview and commit, and preserves retry identity", async () => {
    const draft = await add();
    expect(fake.docs.get(`purchaseDrafts/${draft.id}`)?.expectedImages).toEqual(
      draft.command.expectedImages,
    );
    expect(await purchaseCheckout.run(req(draft.command))).toEqual({
      id: draft.id,
      cart: expect.any(Object),
    });
    await expect(preview(draft.cart.revision)).rejects.toMatchObject({
      code: "failed-precondition",
    });
    await expect(
      purchaseCheckout.run(
        req({
          action: "commit",
          operationId: randomUUID(),
          previewId: randomUUID(),
          previewHash: "a".repeat(64),
          confirmed: true,
          paymentMethod: "BANK_TRANSFER",
        }),
      ),
    ).rejects.toThrow("Ảnh món chưa tải xong");
    expect(fake.docs.get(`carts/${uid}`)?.activeCheckoutId).toBeUndefined();
    await upload(draft);
    await expect(preview(2)).resolves.toMatchObject({
      total: 25000 + 324750 + 125000,
    });
  });
  it("holds checkout after first storage failure, retries same reservation, and readies exactly once", async () => {
    const draft = await add();
    fake.save.mockRejectedValueOnce(Error("storage offline"));
    await expect(upload(draft)).rejects.toThrow("storage offline");
    await expect(preview(1)).rejects.toThrow("Ảnh món chưa tải xong");
    await upload(draft);
    await upload(draft);
    expect(fake.save).toHaveBeenCalledTimes(2);
    expect(fake.docs.get(`carts/${uid}`)?.revision).toBe(2);
    expect(fake.docs.get(`purchaseDrafts/${draft.id}`)?.images).toHaveLength(1);
  });
  it("blocks during upload, blocks commit if current readiness changes, then permits commit with complete media", async () => {
    const draft = await add();
    let finish!: () => void;
    const saved = new Promise<void>((resolve) => {
      finish = resolve;
    });
    fake.save.mockImplementationOnce(() => saved);
    const uploading = upload(draft);
    await vi.waitFor(() => expect(fake.save).toHaveBeenCalledTimes(1));
    await expect(preview(1)).rejects.toThrow("Ảnh món chưa tải xong");
    finish();
    await uploading;
    const p = (await preview(2)) as { id: string; previewHash: string };
    const stored = fake.docs.get(`purchaseDrafts/${draft.id}`)!;
    const ready = structuredClone(stored.images) as Record<string, unknown>[];
    stored.images = [{ ...ready[0], state: "pending" }];
    const commit = {
      action: "commit",
      operationId: randomUUID(),
      previewId: p.id,
      previewHash: p.previewHash,
      confirmed: true,
      paymentMethod: "BANK_TRANSFER",
    };
    await expect(purchaseCheckout.run(req(commit))).rejects.toThrow(
      "Ảnh món chưa tải xong",
    );
    stored.images = ready;
    await expect(purchaseCheckout.run(req(commit))).resolves.toMatchObject({
      state: "pending",
    });
    const before = structuredClone(fake.docs.get(`purchaseDrafts/${draft.id}`));
    await upload(draft); // Same ready operation is an idempotent receipt, no write.
    expect(fake.docs.get(`purchaseDrafts/${draft.id}`)).toEqual(before);
    await expect(
      upload(draft, uid, { operationId: randomUUID() }),
    ).rejects.toThrow();
    expect(fake.docs.get(`purchaseDrafts/${draft.id}`)).toEqual(before);
  });
  it("rejects another owner, wrong operation, wrong item and changed bytes without storage I/O", async () => {
    const draft = await add();
    await expect(upload(draft, "other-owner")).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(
      upload(draft, uid, { operationId: randomUUID() }),
    ).rejects.toThrow();
    await expect(upload(draft, uid, { itemIndex: 1 })).rejects.toThrow();
    const altered = Buffer.from(bytes);
    altered[altered.length - 1] ^= 1;
    await expect(
      upload(draft, uid, { base64: altered.toString("base64") }),
    ).rejects.toThrow();
    expect(fake.save).not.toHaveBeenCalled();
  });
  it("fails closed for old stored drafts, but new explicit no-image requests work", async () => {
    const draft = await add([]);
    await expect(preview(1)).resolves.toMatchObject({
      total: 25000 + 324750 + 125000,
    });
    const stored = fake.docs.get(`purchaseDrafts/${draft.id}`)!;
    delete stored.mediaContractVersion;
    delete stored.expectedImages;
    await expect(preview(1)).rejects.toThrow("Yêu cầu cũ chưa xác nhận đủ ảnh");
  });
  it.each(["not reserved", "pending"])(
    "allows retained row checkout after removing a row with %s media, but retains current-row gates",
    async (removedState) => {
      const images = [0, 1].map((itemIndex) => ({
        itemIndex,
        operationId: randomUUID(),
        hash: digest,
      }));
      const draft = await add(images, [
        { name: "Tai nghe", quantity: 1, variant: "", unitSourceMinor: 100 },
        { name: "Bàn phím", quantity: 1, variant: "", unitSourceMinor: 200 },
      ]);
      if (removedState === "pending") {
        fake.save.mockRejectedValueOnce(Error("second row storage offline"));
        await expect(
          upload(draft, uid, {
            itemIndex: 1,
            operationId: images[1].operationId,
          }),
        ).rejects.toThrow("second row storage offline");
      }
      // The cart mutation removes a line and advances its revision; the immutable
      // source request retains both rows and their declared media.
      const cart = fake.docs.get(`carts/${uid}`)!;
      cart.items = (cart.items as { custom: { itemIndex: number } }[]).filter(
        (i) => i.custom.itemIndex === 0,
      );
      cart.revision = Number(cart.revision) + 1;
      await expect(preview(2)).rejects.toThrow("Ảnh món chưa tải xong");
      await expect(
        upload(draft, uid, {
          itemIndex: 1,
          operationId: images[1].operationId,
        }),
      ).rejects.toThrow(
        "Món đã chuyển sang thanh toán hoặc không còn trong giỏ",
      );
      await upload(draft);
      const p = (await preview(3)) as {
        id: string;
        previewHash: string;
        lines: unknown[];
      };
      expect(p.lines).toHaveLength(1);
      await expect(
        purchaseCheckout.run(
          req({
            action: "commit",
            operationId: randomUUID(),
            previewId: p.id,
            previewHash: p.previewHash,
            confirmed: true,
            paymentMethod: "BANK_TRANSFER",
          }),
        ),
      ).resolves.toMatchObject({
        state: "pending",
        total: 25000 + 324750 + 125000,
      });
    },
  );
  it("rejects finalization when its exact row is removed during storage I/O", async () => {
    const images = [0, 1].map((itemIndex) => ({
      itemIndex,
      operationId: randomUUID(),
      hash: digest,
    }));
    const draft = await add(images, [
      { name: "Tai nghe", quantity: 1, variant: "", unitSourceMinor: 100 },
      { name: "Bàn phím", quantity: 1, variant: "", unitSourceMinor: 200 },
    ]);
    let finish!: () => void;
    fake.save.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const uploading = upload(draft, uid, {
      itemIndex: 1,
      operationId: images[1].operationId,
    });
    await vi.waitFor(() => expect(fake.save).toHaveBeenCalledTimes(1));
    const cart = fake.docs.get(`carts/${uid}`)!;
    cart.items = (cart.items as { custom: { itemIndex: number } }[]).filter(
      (i) => i.custom.itemIndex === 0,
    );
    cart.revision = Number(cart.revision) + 1;
    finish();
    await expect(uploading).rejects.toThrow(
      "Món đã chuyển sang thanh toán hoặc không còn trong giỏ",
    );
    const registered = fake.docs.get(`purchaseDrafts/${draft.id}`)!.images as {
      state: string;
    }[];
    expect(registered[0].state).toBe("pending");
    expect(cart.revision).toBe(2);
  });
  it("requires all distinct images on the same item before review", async () => {
    const secondBytes = Buffer.from(bytes);
    secondBytes[secondBytes.length - 1] ^= 1;
    const images = [
      { itemIndex: 0, operationId: randomUUID(), hash: digest },
      {
        itemIndex: 0,
        operationId: randomUUID(),
        hash: createHash("sha256").update(secondBytes).digest("hex"),
      },
    ];
    const draft = await add(images);
    await upload(draft);
    await expect(preview(2)).rejects.toThrow("Ảnh món chưa tải xong");
    await upload(draft, uid, {
      operationId: images[1].operationId,
      base64: secondBytes.toString("base64"),
    });
    await expect(preview(3)).resolves.toMatchObject({
      total: 25000 + 324750 + 125000,
    });
  });
  it("rejects invalid declarations and duplicate operations or item images", () => {
    const image = { itemIndex: 0, operationId: randomUUID(), hash: digest };
    expect(
      expectedPurchaseImagesSchema.safeParse([{ ...image, hash: "bad" }])
        .success,
    ).toBe(false);
    expect(expectedPurchaseImagesSchema.safeParse([image, image]).success).toBe(
      false,
    );
    expect(
      expectedPurchaseImagesSchema.safeParse([
        image,
        { ...image, operationId: randomUUID() },
      ]).success,
    ).toBe(false);
    expect(() =>
      assertPurchaseMediaComplete({
        ownerId: uid,
        mediaContractVersion: 1,
        expectedImages: [],
        images: [{ state: "pending" }],
      }),
    ).toThrow();
  });
  it("rejects declarations pointing outside the request before cart mutation", async () => {
    await expect(
      add([{ itemIndex: 1, operationId: randomUUID(), hash: digest }]),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(fake.docs.has(`carts/${uid}`)).toBe(false);
  });
});

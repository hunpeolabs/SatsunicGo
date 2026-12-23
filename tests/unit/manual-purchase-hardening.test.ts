import { describe, expect, it } from "vitest";
import {
  editableRequestSchema,
  hasEditableContent,
  readEditableRequest,
  researchedPriceError,
  pendingRequestSchema,
  recoveryMatch,
  storeEditableRequest,
  draftOwnerAction,
  sameSubmissionOwner,
} from "../../src/features/requests/manual-purchase-hardening";
const image = {
  id: "3805f3b9-53fd-4896-a921-6928db92cdf4",
  hash: "a".repeat(64),
  line: 0,
  name: "original.png",
  mime: "image/png",
};
const draft = {
  version: 2,
  market: "US",
  items: [
    {
      content: "Tai nghe",
      quantity: 3,
      variant: "Đen",
      researchedPrice: "58.00",
    },
    { content: "https://", quantity: 0, variant: "", researchedPrice: "-" },
  ],
  notes: "",
  preferredStore: "",
  budget: "",
  desiredBy: "",
  images: [],
};
describe("manual purchase editable draft recovery", () => {
  it("round trips a completed row and partially entered second row without applying submit validation", () => {
    expect(readEditableRequest(JSON.stringify(draft))).toEqual(draft);
  });
  it("preserves incomplete negative and fractional quantity to allow correction", () => {
    const changed = {
      ...draft,
      items: [{ ...draft.items[0], quantity: -1.5 }],
    };
    expect(
      readEditableRequest(JSON.stringify(changed))?.items[0].quantity,
    ).toBe(-1.5);
  });
  it("reads legacy canonical drafts while preserving market price precision and URLs", () => {
    const old = {
      market: "US",
      items: [
        {
          name: "Tai nghe",
          url: "https://example.com/item",
          quantity: 3,
          unitSourceMinor: 5801,
        },
      ],
      notes: "Ghi chú",
    };
    const result = readEditableRequest(JSON.stringify(old));
    expect(result?.items[0]).toMatchObject({
      content: "Tai nghe\nhttps://example.com/item",
      quantity: 3,
      researchedPrice: "58.01",
    });
  });
  it("stores only bounded missing-image metadata and no bytes for image-only drafts", () => {
    const imageOnly = {
      ...draft,
      items: [{ content: "", quantity: 1, variant: "", researchedPrice: "1" }],
      images: [image],
    };
    let stored = "";
    storeEditableRequest(
      {
        setItem: (_, value) => {
          stored = value;
        },
      },
      "request-draft:anonymous",
      imageOnly,
    );
    expect(readEditableRequest(stored)?.images).toEqual([image]);
    expect(stored).not.toContain("base64");
    expect(
      editableRequestSchema.safeParse({
        ...imageOnly,
        images: [{ ...image, base64: "unbounded" }],
      }).success,
    ).toBe(false);
  });
  it("rejects corrupt, oversized and out of item bounds image metadata", () => {
    expect(readEditableRequest("{")).toBeNull();
    expect(readEditableRequest(" ".repeat(100001))).toBeNull();
    expect(
      readEditableRequest(
        JSON.stringify({ ...draft, images: [{ ...image, line: 29 }] }),
      ),
    ).toBeNull();
  });
  it.each(["denied", "quota exceeded"])(
    "reports %s storage without changing the draft",
    (reason) => {
      expect(() =>
        storeEditableRequest(
          {
            setItem: () => {
              throw Error(reason);
            },
          },
          "request-draft:anonymous",
          draft,
        ),
      ).toThrow(reason);
      expect(draft.items[1].content).toBe("https://");
    },
  );
});
describe("manual step price rules", () => {
  it.each(["", "0", "-1", "1.001", "1,00", "1e3", "9999999999999999"])(
    "rejects malformed or out of range US price %s before review",
    (raw) => expect(researchedPriceError(raw, "US")).not.toBe(""),
  );
  it.each(["0.01", "58", "58.01"])("accepts USD %s", (raw) =>
    expect(researchedPriceError(raw, "US")).toBe(""),
  );
  it.each(["JP", "KR"] as const)(
    "requires positive whole %s prices",
    (market) => {
      expect(researchedPriceError("5800", market)).toBe("");
      expect(researchedPriceError("5800.1", market)).not.toBe("");
      expect(researchedPriceError("0", market)).not.toBe("");
    },
  );
});
describe("manual immutable upload recovery and account boundaries", () => {
  const expected = {
    hash: image.hash,
    operationId: image.id,
    itemIndex: 1,
    uploaded: false,
  };
  const payload = JSON.stringify({
    market: "US",
    items: [
      { name: "First", quantity: 1, unitSourceMinor: 100 },
      { name: "Second", quantity: 1, unitSourceMinor: 100 },
    ],
    notes: "",
  });
  const pending = {
    cartRevision: 2,
    operationId: "99999999-9999-4999-8999-999999999999",
    payload,
    orderId: "draft-one",
    images: [expected],
  };
  it("requires exact original hash and original item index", () => {
    expect(recoveryMatch(expected, { hash: image.hash, line: 1 })).toBe(true);
    expect(recoveryMatch(expected, { hash: "b".repeat(64), line: 1 })).toBe(
      false,
    );
    expect(recoveryMatch(expected, { hash: image.hash, line: 0 })).toBe(false);
  });
  it("keeps stable UUID and submitted payload across upload retry", () => {
    expect(
      pendingRequestSchema.parse(JSON.parse(JSON.stringify(pending))),
    ).toEqual(pending);
  });
  it("rejects malformed snapshots, invalid image indexes and duplicate operations", () => {
    expect(
      pendingRequestSchema.safeParse({ ...pending, payload: "{" }).success,
    ).toBe(false);
    expect(
      pendingRequestSchema.safeParse({
        ...pending,
        images: [{ ...expected, itemIndex: 2 }],
      }).success,
    ).toBe(false);
    expect(
      pendingRequestSchema.safeParse({
        ...pending,
        images: [expected, expected],
      }).success,
    ).toBe(false);
  });
  it("does not invent an original item index for older multirow pending images", () => {
    const { itemIndex: _unknown, ...oldImage } = expected;
    expect(
      pendingRequestSchema.safeParse({ ...pending, images: [oldImage] })
        .success,
    ).toBe(false);
  });
  it("does not overwrite existing account draft on guest login; clears on account switch/signout", () => {
    expect(draftOwnerAction(null, "A", true, false)).toBe("choose");
    expect(draftOwnerAction(null, "A", false, false)).toBe("retain");
    expect(draftOwnerAction(null, "A", true, true)).toBe("retain");
    expect(draftOwnerAction("A", "B", true, false)).toBe("reset");
    expect(draftOwnerAction("A", null, false, false)).toBe("reset");
  });
  it("rejects stale completion even after A switches away and back to A", () => {
    const operation = { uid: "A", version: 1 };
    expect(sameSubmissionOwner(operation, { uid: "A", version: 1 })).toBe(true);
    expect(sameSubmissionOwner(operation, { uid: "B", version: 2 })).toBe(
      false,
    );
    expect(sameSubmissionOwner(operation, { uid: "A", version: 3 })).toBe(
      false,
    );
  });
});

it("treats only genuinely empty account drafts as empty while preserving partial and image-only work", () => {
  const empty = editableRequestSchema.parse({
    version: 2,
    market: "US",
    items: [{ content: "", quantity: 1, variant: "", researchedPrice: "" }],
    notes: "",
    preferredStore: "",
    budget: "",
    desiredBy: "",
    images: [],
  });
  expect(hasEditableContent(empty)).toBe(false);
  expect(hasEditableContent(null)).toBe(false);
  const variants = [
    { ...empty, items: [{ ...empty.items[0], content: "https://" }] },
    { ...empty, items: [{ ...empty.items[0], researchedPrice: "-" }] },
    { ...empty, items: [{ ...empty.items[0], quantity: 0 }] },
    { ...empty, items: [{ ...empty.items[0], variant: "Đen" }] },
    { ...empty, items: [{ ...empty.items[0], condition: "used" as const }] },
    { ...empty, items: [empty.items[0], empty.items[0]] },
    { ...empty, images: [{ ...image, mime: "image/png" as const }] },
    { ...empty, notes: "Ghi chú" },
    { ...empty, preferredStore: "Cửa hàng" },
    { ...empty, budget: "0" },
    { ...empty, desiredBy: "2026-10-20" },
  ];
  for (const partial of variants)
    expect(hasEditableContent(partial)).toBe(true);
});

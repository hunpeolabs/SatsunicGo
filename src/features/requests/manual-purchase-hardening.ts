import { z } from "zod";
import { requestSchema } from "../../../packages/domain";
import { requestInputText } from "../../../packages/domain/request-input";
import { decimalSourceMinor } from "../../../packages/domain/purchase-checkout";

export const editableImageSchema = z
  .object({
    id: z.uuid(),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    line: z.number().int().min(0).max(29),
    name: z.string().max(255),
    mime: z.enum(["image/png", "image/jpeg", "image/webp"]).optional(),
  })
  .strict();
export const editableRequestSchema = z
  .object({
    version: z.literal(2),
    market: z.enum(["US", "JP", "KR"]),
    items: z
      .array(
        z
          .object({
            content: z.string().max(2400),
            quantity: z.number().finite().min(-1000000).max(1000000),
            variant: z.string().max(200),
            researchedPrice: z.string().max(16).optional(),
            researchedVnd: z.string().max(16).optional(),
            weightLb: z.string().max(16).optional(),
            condition: z.enum(["new", "used", "any"]).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(30),
    notes: z.string().max(2000),
    preferredStore: z.string().max(160),
    budget: z.string().max(32),
    desiredBy: z.string().max(10),
    images: z.array(editableImageSchema).max(6),
  })
  .strict()
  .refine((d) => d.images.every((i) => i.line < d.items.length));
export type EditableRequest = z.infer<typeof editableRequestSchema>;
export function readEditableRequest(
  raw: string | null,
): EditableRequest | null {
  if (!raw || raw.length > 100000) return null;
  try {
    const data = JSON.parse(raw);
    const current = editableRequestSchema.safeParse(data);
    if (current.success) return current.data;
    const old = requestSchema.parse(data);
    return editableRequestSchema.parse({
      version: 2,
      market: old.market,
      items: old.items.map((i) => ({
        content: requestInputText(i),
        quantity: i.quantity,
        variant: i.variant,
        researchedPrice:
          i.unitSourceMinor === undefined
            ? ""
            : String(i.unitSourceMinor / (old.market === "US" ? 100 : 1)),
        ...(i.unitPriceVnd !== undefined
          ? { researchedVnd: String(i.unitPriceVnd) }
          : {}),
        ...(i.weightLb !== undefined ? { weightLb: String(i.weightLb) } : {}),
        ...(i.condition ? { condition: i.condition } : {}),
      })),
      notes: old.notes,
      preferredStore: old.preferredStore ?? "",
      budget: old.budget?.toString() ?? "",
      desiredBy: old.desiredAt
        ? new Date(old.desiredAt).toISOString().slice(0, 10)
        : "",
      images: [],
    });
  } catch {
    return null;
  }
}
export function researchedPriceError(
  raw: string | undefined,
  market: "US" | "JP" | "KR",
) {
  if (!raw) return "Nhập giá bạn đã tìm hiểu cho món này.";
  try {
    decimalSourceMinor(raw, market);
    return "";
  } catch {
    return market === "US"
      ? "Nhập giá USD lớn hơn 0, tối đa 2 số sau dấu chấm."
      : "Nhập giá lớn hơn 0 bằng số nguyên, không có phần thập phân.";
  }
}
export type RecoveryImage = {
  hash: string;
  operationId: string;
  itemIndex: number;
  uploaded: boolean;
};
export const pendingRequestSchema = z
  .object({
    cartRevision: z.number().int().nonnegative(),
    operationId: z.uuid(),
    payload: z.string().max(100000),
    orderId: z.string().min(1).max(160).optional(),
    images: z
      .array(
        z
          .object({
            hash: z.string().regex(/^[a-f0-9]{64}$/),
            operationId: z.uuid(),
            itemIndex: z.number().int().min(0).max(29),
            uploaded: z.boolean(),
            name: z.string().max(255).optional(),
            mime: z.enum(["image/png", "image/jpeg", "image/webp"]).optional(),
          })
          .strict(),
      )
      .max(6),
  })
  .strict()
  .refine((d) => {
    try {
      const request = requestSchema.safeParse(JSON.parse(d.payload));
      return (
        request.success &&
        d.images.every((i) => i.itemIndex < request.data.items.length) &&
        new Set(d.images.map((i) => i.operationId)).size === d.images.length &&
        new Set(d.images.map((i) => `${i.itemIndex}:${i.hash}`)).size ===
          d.images.length
      );
    } catch {
      return false;
    }
  });
export function recoveryMatch(
  expected: RecoveryImage,
  actual: { hash: string; line?: number },
) {
  return (
    expected.hash === actual.hash && expected.itemIndex === (actual.line ?? 0)
  );
}

export function storeEditableRequest(
  storage: Pick<Storage, "setItem">,
  key: string,
  draft: unknown,
) {
  const bounded = editableRequestSchema.parse(draft);
  storage.setItem(key, JSON.stringify(bounded));
}
export function draftOwnerAction(
  previous: string | null,
  next: string | null,
  hasSaved: boolean,
  hasPending: boolean,
) {
  if (previous && previous !== next) return "reset";
  if (!previous && next && hasSaved && !hasPending) return "choose";
  return "retain";
}
export function sameSubmissionOwner(
  captured: { uid: string; version: number },
  current: { uid: string | null; version: number },
) {
  return captured.uid === current.uid && captured.version === current.version;
}

export function hasEditableContent(draft: EditableRequest | null) {
  if (!draft) return false;
  return Boolean(
    draft.images.length ||
    draft.items.length > 1 ||
    draft.notes.trim() ||
    draft.preferredStore.trim() ||
    draft.budget ||
    draft.desiredBy ||
    draft.items.some(
      (item) =>
        item.content.trim() ||
        item.researchedPrice ||
        item.researchedVnd ||
        item.weightLb ||
        item.variant.trim() ||
        item.quantity !== 1 ||
        item.condition,
    ),
  );
}

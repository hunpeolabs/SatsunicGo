import { createHash } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { expectedPurchaseImagesSchema } from "../../packages/domain/purchase-checkout";

type DraftMedia = {
  ownerId?: unknown;
  mediaContractVersion?: unknown;
  expectedImages?: unknown;
  images?: unknown;
};
export function purchaseImageId(uid: string, operationId: string) {
  return createHash("sha256").update(`${uid}:${operationId}`).digest("hex");
}
function declared(draft: DraftMedia) {
  const parsed = expectedPurchaseImagesSchema.safeParse(draft.expectedImages);
  // Pre-contract drafts cannot prove the absence of a delayed first upload.
  // Existing committed checkouts are read independently and remain compatible.
  if (draft.mediaContractVersion !== 1 || !parsed.success)
    throw new HttpsError(
      "failed-precondition",
      "Yêu cầu cũ chưa xác nhận đủ ảnh. Thêm lại món trước khi thanh toán.",
    );
  return parsed.data;
}
export function assertPurchaseImageDeclared(
  draft: DraftMedia,
  image: { itemIndex: number; operationId: string; digest: string },
) {
  const match = declared(draft).find(
    (i) => i.operationId === image.operationId,
  );
  if (
    !match ||
    match.itemIndex !== image.itemIndex ||
    match.hash !== image.digest
  )
    throw new HttpsError(
      "failed-precondition",
      "Ảnh chưa khớp với món đã thêm. Chọn lại đúng ảnh ban đầu.",
    );
}
export function assertPurchaseMediaComplete(
  draft: DraftMedia,
  activeItemIndexes?: readonly number[],
) {
  const expected = declared(draft);
  const active = activeItemIndexes && new Set(activeItemIndexes);
  const required = active
    ? expected.filter((e) => active.has(e.itemIndex))
    : expected;
  const images = Array.isArray(draft.images)
    ? (draft.images as Record<string, unknown>[])
    : [];
  if (
    (draft.images !== undefined && !Array.isArray(draft.images)) ||
    images.filter((i) => !active || active.has(Number(i.itemIndex))).length !==
      required.length ||
    images.some(
      (i) =>
        !expected.some(
          (e) =>
            i.id === purchaseImageId(String(draft.ownerId), e.operationId) &&
            i.itemIndex === e.itemIndex &&
            i.digest === e.hash,
        ),
    ) ||
    new Set(images.map((i) => i.id)).size !== images.length ||
    required.some(
      (e) =>
        !images.some(
          (i) =>
            i.id === purchaseImageId(String(draft.ownerId), e.operationId) &&
            i.itemIndex === e.itemIndex &&
            i.digest === e.hash &&
            i.state === "ready",
        ),
    )
  )
    throw new HttpsError(
      "failed-precondition",
      "Ảnh món chưa tải xong. Hoàn tất tải ảnh trước khi thanh toán.",
    );
}

import { HttpsError } from "firebase-functions/v2/https";

export function modelPausedError() {
  return new HttpsError(
    "failed-precondition",
    "Tư vấn AI đang tạm dừng. Anh/chị có thể liên hệ người bán hoặc gửi yêu cầu mua hộ.",
    { reason: "ASK_MODEL_PAUSED" },
  );
}

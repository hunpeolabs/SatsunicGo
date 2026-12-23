import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";

function paused() {
  throw new HttpsError(
    "failed-precondition",
    "Tư vấn AI đang tạm dừng. Anh/chị có thể gửi yêu cầu mua hộ hoặc liên hệ người bán.",
    { reason: "ASK_MODEL_PAUSED" },
  );
}

export const askWorkflow = onCall(
  { region: "asia-southeast1", enforceAppCheck: true },
  paused,
);
export const currentAskConversation = onCall(
  { region: "asia-southeast1", enforceAppCheck: true },
  paused,
);
export const askFeedbackCleanup = onSchedule(
  {
    schedule: "every 60 minutes",
    timeZone: "UTC",
    timeoutSeconds: 60,
    region: "asia-southeast1",
    maxInstances: 1,
    retryCount: 0,
    maxRetrySeconds: 0,
  },
  () => {},
);

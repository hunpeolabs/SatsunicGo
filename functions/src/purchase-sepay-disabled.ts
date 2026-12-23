import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { onDocumentCreated } from "firebase-functions/v2/firestore";

export const purchaseSePayPayment = onCall(
  { region: "asia-southeast1", enforceAppCheck: true },
  () => {
    throw new HttpsError(
      "failed-precondition",
      "Kênh SePay thử nghiệm đã tạm dừng. Vui lòng chuyển khoản ngân hàng.",
      { reason: "SEPAY_SANDBOX_DISABLED" },
    );
  },
);

export const purchaseSePayIpn = onRequest(
  { region: "asia-southeast1", cors: false },
  (_req, res) => {
    res.status(410).json({ code: "SEPAY_SANDBOX_DISABLED" });
  },
);

export const purchaseSePayInboxWorker = onDocumentCreated(
  { region: "asia-southeast1", document: "purchaseSePayInbox/{id}", retry: true },
  () => {},
);

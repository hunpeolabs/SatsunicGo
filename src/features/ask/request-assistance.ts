import { searchViews } from "../../../packages/domain/ask-language-query";
import type { AskAnswer, AskLanguage } from "./knowledge";

/** Navigation guidance only. It cannot authorize creating an order or payment. */
export function requestAssistanceIntent(text: string): boolean {
  if (!text.trim() || text.length > 1000) return false;
  const value = searchViews(text).folded.trim();
  if (
    /[?？]/u.test(text) ||
    /\b(?:la gi|nhu the nao|cach|quy trinh|how|what|explain)\b/u.test(value)
  )
    return false;
  if (
    /\b(?:khong|dung|chua|do not|don't|never)\s+(?:muon\s+|want to\s+)?(?:nho\s+)?(?:mua|buy|purchase|request)\b/u.test(
      value,
    )
  )
    return false;
  if (
    /\b(?:thanh toan|tra tien|chuyen tien|chuyen khoan|chap nhan|duyet|xac nhan|huy don|hoan tien|payment|pay|checkout|submit|accept|approve|confirm|cancel|refund|track|tra cuu|ma don|order id)\b/u.test(
      value,
    )
  )
    return false;
  return /^(?:(?:toi|minh|anh|chi)\s+(?:muon\s+)?(?:nho\s+)?|(?:please\s+)?(?:i\s+(?:want|would like)\s+(?:to\s+)?)?)?(?:mua ho\b|(?:request|need)\s+(?:buying|purchase)\s+assistance\b|help me buy\b)/u.test(
    value,
  );
}
export function requestAssistanceAnswer(language: AskLanguage): AskAnswer {
  const vi = language === "vi";
  return {
    language,
    title: vi ? "Thêm món cần mua hộ" : "Add a request item",
    paragraphs: [
      vi
        ? "Mở biểu mẫu mua hộ, nhập tên hoặc link sản phẩm, chọn quốc gia nguồn, mẫu, số lượng và giá tham khảo. Anh/chị kiểm tra từng món rồi thêm vào giỏ để thanh toán toàn bộ số tiền hiển thị. Nhân viên mua hộ sau khi tiền được xác nhận; nếu cần đổi sản phẩm hoặc điều chỉnh chi phí, anh/chị sẽ được hỏi trước."
        : "Open the request form and enter the product name or link, source country, variant, quantity and researched price. Review each item, add it to your cart and pay the displayed amount in full. Staff purchase after payment is confirmed; product or cost changes require your approval.",
    ],
    bullets: [],
    sourceIds: [],
    action: "request",
  };
}

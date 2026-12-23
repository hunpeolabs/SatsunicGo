import {
  preferredLanguage,
  searchViews,
} from "../../../packages/domain/ask-language-query";
import type { z } from "zod";
import type { AskCommandPlan } from "../../../packages/domain/ask-command-plan";
import { requestSchema } from "../../../packages/domain";
export type AskLanguage = "vi" | "en";
export type AskAnswer = {
  commandPlan?: AskCommandPlan;
  language: AskLanguage;
  contentLanguage?: string;
  title: string;
  paragraphs: string[];
  bullets: string[];
  sourceIds: string[];
  action: string;
  followUp?: string;
  draft?: z.infer<typeof requestSchema>;
  shoppingDraft?: z.infer<ReturnType<typeof requestSchema.partial>>;
};
export function sourceLink(id: string, language: AskLanguage = "vi") {
  const vi = language === "vi";
  return {
    href: /^post:[a-z0-9-]{2,100}$/.test(id)
      ? `/posts/${id.slice(5)}`
      : /^product:[a-z0-9-]{2,100}$/.test(id)
        ? `/products/${id.slice(8)}`
        : id === "privacy"
          ? "/privacy"
          : id === "fees"
            ? "/fees"
            : id === "membership"
              ? "/membership"
              : id === "request"
                ? "/request"
                : "/how-it-works",
    label:
      id.startsWith("post:") || id.startsWith("product:")
        ? id.startsWith("product:")
          ? vi
            ? "Sản phẩm"
            : "Product"
          : vi
            ? "Bài viết tham khảo"
            : "Reference article"
        : id === "privacy"
          ? vi
            ? "Quyền riêng tư"
            : "Privacy"
          : id === "fees"
            ? vi
              ? "Biểu phí"
              : "Shipping rates"
            : id === "membership"
              ? "Membership"
              : id === "request"
                ? vi
                  ? "Gửi yêu cầu mua hộ"
                  : "Request an item"
                : vi
                  ? "Cách hoạt động"
                  : "How it works",
  };
}
export function detectLanguage(
  text: string,
  current: AskLanguage,
): AskLanguage {
  return text.length > 1000 ? current : preferredLanguage(text, current);
}
export function retrieveSelection(p: {
  question: string;
  history: string[];
  sessionId: string;
  language: AskLanguage;
}) {
  const q = searchViews(p.question).folded;
  return {
    topic:
      /\b(?:coc|so du|deposit|balance)\b|50%/.test(q) &&
      !/\b(?:bank|loan|sheet|network|homework)\b/.test(q)
        ? "deposit"
        : /\b(?:chua co link|khong co link|without (?:a |an |the )?(?:product )?link|no (?:product )?link|ten san pham)\b/.test(
              q,
            )
          ? "request"
          : /\b(?:mua ho|buying assistance|buying service)\b/.test(q) ||
              /\b(?:how.*buying.*work|satsunicgo.*work)\b/.test(q)
            ? "workflow"
            : "outside",
  };
}
export function buildAnswer(
  p: { topic: string },
  language: AskLanguage,
): AskAnswer {
  const vi = language === "vi";
  if (p.topic === "deposit")
    return {
      language,
      title: vi
        ? "Thanh toán theo loại đơn"
        : "Payment depends on your order type",
      paragraphs: [
        vi
          ? "Sản phẩm niêm yết thanh toán toàn bộ theo giá trọn gói. Với yêu cầu mua hộ mới, anh/chị nhập giá tham khảo và thanh toán toàn bộ số tiền hiển thị khi kiểm tra giỏ. Nhân viên mua hộ sau khi tiền được xác nhận; thay đổi sản phẩm hoặc chi phí cần anh/chị đồng ý trước. Đơn đã có được xử lý theo thông tin thanh toán của chính đơn đó."
          : "Listed products use one full payment at the listed total. For new custom requests, enter researched prices and pay the displayed checkout amount in full. Staff purchase after payment is confirmed; product or cost changes require your approval. Existing orders follow their own recorded payment details.",
      ],
      bullets: [],
      sourceIds: ["fees"],
      action: "fees",
    };
  if (p.topic === "request")
    return {
      language,
      title: vi
        ? "Chưa có link vẫn gửi được"
        : "You can request an item without a link",
      paragraphs: [
        vi
          ? "Nếu sản phẩm chưa có trong danh mục, nhập tên sản phẩm, số lượng, mẫu, quốc gia nguồn và giá tham khảo trong biểu mẫu mua hộ. Kiểm tra từng món rồi thêm vào giỏ. Sản phẩm niêm yết dùng giá trọn gói; giỏ hàng thanh toán toàn bộ số tiền hiển thị."
          : "For a product outside the catalog, enter its name, quantity, variant, source country and researched price in the request form. Review each item before adding to cart. Listed products use an all-inclusive price; pay the displayed checkout amount in full.",
      ],
      bullets: [],
      sourceIds: ["request"],
      action: "request",
    };
  return {
    language,
    title: vi ? "Từ yêu cầu đến nhận hàng" : "From request to delivery",
    paragraphs: [
      vi
        ? "Chọn sản phẩm niêm yết hoặc nhập món cần mua hộ cùng giá tham khảo → kiểm tra giỏ và thông tin nhận hàng → thanh toán toàn bộ số tiền hiển thị → nhân viên mua hộ sau khi tiền được xác nhận → đóng gói và giao hàng. Thay đổi sản phẩm hoặc chi phí cần anh/chị đồng ý trước."
        : "Select a listed product or enter a custom item with its researched price → review cart and delivery details → pay the displayed amount in full → staff purchase after payment confirmation → pack and deliver. Product or cost changes require your approval.",
    ],
    bullets: [],
    sourceIds: ["workflow"],
    action: "workflow",
  };
}

import { privacyIntro, privacySections } from "./privacy-content";
import { restrictedBody } from "./restricted-content";
export const purchaseTerms = {
  title: "Điều khoản mua hộ",
  intro: "Những điều bạn cần biết về thanh toán, đổi trả và hoàn tiền.",
  sections: [
    {
      id: "listed-products",
      title: "Sản phẩm trong danh mục",
      body: "Tiền sản phẩm bằng giá VND nhân số lượng. Phí mua hộ tính một lần mỗi đơn, phí gửi tính theo tổng cân nặng (lb). Bạn chuyển khoản toàn bộ theo số tiền và nội dung chuyển khoản trên đơn.",
    },
    {
      id: "custom-products",
      title: "Sản phẩm ngoài danh mục",
      body: "Bạn nhập sản phẩm và giá tham khảo, kiểm tra giỏ rồi thanh toán toàn bộ số tiền hiển thị. Nhân viên mua hộ sau khi tiền được xác nhận; thay đổi sản phẩm hoặc chi phí cần bạn đồng ý trước.",
    },
    {
      id: "returns-and-refunds",
      title: "Đổi trả, hủy đơn và hoàn tiền",
      body: "Các điều kiện này chưa được duyệt. SatsunicGo cần hoàn tất và công bố điều khoản trước khi nhận giao dịch thực tế.",
    },
  ],
};
export const publicCopy: Record<string, [string, string]> = {
  "how-it-works": [
    "Mua hộ từng bước",
    "Sản phẩm niêm yết: chọn sản phẩm → thanh toán toàn bộ → nhân viên mua hộ → nhận, đóng gói và giao hàng.\n\nSản phẩm chưa có trong danh mục: nhập sản phẩm và giá tham khảo → kiểm tra giỏ và thông tin nhận hàng → thanh toán toàn bộ số tiền hiển thị → nhân viên mua hộ sau khi tiền được xác nhận → giao hàng. Thay đổi sản phẩm hoặc chi phí cần bạn đồng ý trước.",
  ],
  fees: [
    "Chi phí được tách rõ",
    "Mua hàng tại Mỹ và giao về Việt Nam. Tổng tiền bằng VND gồm giá sản phẩm nhân số lượng, phí mua hộ một lần cho mỗi đơn và phí gửi tính theo tổng cân nặng (lb). Khách hàng chuyển khoản toàn bộ trước khi nhân viên mua hộ.",
  ],
  membership: [
    "Quyền lợi cho người mua thường xuyên",
    "FREE, PLUS và BUSINESS đang chờ duyệt giá và quyền lợi. Chưa mở bán. Quyền lợi của đơn được giữ theo snapshot tại thời điểm duyệt báo giá.",
  ],
  support: [
    "Hỗ trợ mua hộ",
    "Bạn có thể mô tả điều cần làm rõ trong yêu cầu mua hộ. Kênh hỗ trợ và giờ nhân viên trực đang chờ cấu hình.",
  ],
  privacy: [
    "Quyền riêng tư",
    [
      privacyIntro,
      ...privacySections.map((section) => `${section.title}\n${section.body}`),
    ].join("\n\n"),
  ],
  terms: [
    purchaseTerms.title,
    [
      purchaseTerms.intro,
      ...purchaseTerms.sections.map(
        (section, index) => `${index + 1}. ${section.title}\n${section.body}`,
      ),
    ].join("\n\n"),
  ],
  restricted: ["Hàng hạn chế", restrictedBody],
};

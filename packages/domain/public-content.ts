import { privacyIntro, privacySections } from "./privacy-content";
import { restrictedBody } from "./restricted-content";
export const purchaseTerms = {
  title: "Điều khoản mua hộ, đổi trả và hoàn tiền",
  intro:
    "Kiểm tra sản phẩm, quy cách và số tiền trước khi thanh toán. Khi cần hủy đơn, đổi trả hoặc hoàn tiền, gửi yêu cầu tại mục Hỗ trợ kèm mã đơn để SatsunicGo đối chiếu và thông báo phương án xử lý.",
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
      title: "Xác nhận và thực hiện hoàn tiền",
      body: "Số tiền hoàn được đối chiếu với khoản đã nhận, phần đơn được hủy hoặc trả và các khoản hoàn trước đó. Khi cần nhận lại hàng, SatsunicGo sẽ kiểm tra tình trạng hàng trước khi xác nhận số tiền cuối cùng. Bạn được thông báo rõ số tiền, căn cứ tính, chi phí đã đồng ý nếu có, phương thức và thời gian dự kiến hoàn của từng trường hợp. Yêu cầu đang được xử lý chưa có nghĩa tiền đã chuyển. Sau khi thực hiện hoàn tiền, SatsunicGo sẽ cung cấp thông tin đối chiếu; thời điểm tiền vào tài khoản còn phụ thuộc ngân hàng hoặc đơn vị thanh toán. Nếu quá thời gian đã được thông báo mà chưa nhận tiền, hãy liên hệ Hỗ trợ kèm mã đơn để kiểm tra.",
    },
    {
      id: "support-and-rights",
      title: "Gửi yêu cầu và bảo vệ thông tin",
      body: "Đăng nhập và mở mục Hỗ trợ để gửi mã đơn, sản phẩm liên quan và phương án bạn mong muốn. Nhân viên sẽ yêu cầu bổ sung thông tin cần thiết trong quá trình đối chiếu. Chỉ cung cấp thông tin nhận tiền qua kênh hỗ trợ được xác nhận; không gửi mật khẩu, mã OTP hoặc thông tin thẻ đầy đủ. Các điều khoản này không loại trừ quyền khiếu nại, yêu cầu bồi thường hoặc quyền khác của người tiêu dùng theo pháp luật áp dụng.",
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

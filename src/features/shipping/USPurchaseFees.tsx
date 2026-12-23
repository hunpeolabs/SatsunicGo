import "../cart/purchase-checkout.css";
import { Link } from "react-router-dom";
import { usePurchaseConfig } from "../../shared/purchase-config";

const vnd = (value: number) => `${value.toLocaleString("vi-VN")} ₫`;
export function USPurchaseFees() {
  const { config, loading, retry } = usePurchaseConfig();
  return (
    <section className="page purchaseCheckout">
      <header className="purchaseHeader">
        <h1>Phí mua hộ hàng Mỹ</h1>
        <p>Mua tại Mỹ, giao hàng về Việt Nam.</p>
      </header>
      <section className="purchaseCard purchaseSummary">
        <h2>Cách tính tổng đơn</h2>
        <div className="purchaseRow">
          <span>Tiền sản phẩm</span>
          <strong>Giá × số lượng</strong>
        </div>
        <div className="purchaseRow">
          <span>Phí mua hộ / đơn</span>
          <strong>
            {config ? vnd(config.serviceFeeVnd) : "Chưa cập nhật"}
          </strong>
        </div>
        <div className="purchaseRow">
          <span>Phí gửi / lb</span>
          <strong>
            {config ? vnd(config.shippingPerLbVnd) : "Chưa cập nhật"}
          </strong>
        </div>
        <p>
          {loading
            ? "Đang tải biểu phí…"
            : config
              ? "Phí gửi = tổng cân nặng các sản phẩm × phí gửi mỗi lb. Toàn bộ số tiền được hiển thị bằng VND trong giỏ hàng."
              : "Biểu phí đang được cập nhật. Liên hệ hỗ trợ để biết thêm."}
        </p>
        {!config && !loading && (
          <button type="button" onClick={retry}>
            Tải lại biểu phí
          </button>
        )}
        <div className="purchaseFeeActions">
          <Link className="primary" to="/products">
            Chọn sản phẩm
          </Link>
          <Link to="/request">Yêu cầu mua hộ</Link>
        </div>
      </section>
    </section>
  );
}

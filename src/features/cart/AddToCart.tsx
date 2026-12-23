import {
  isPurchaseMarketActive,
  purchaseUnavailableMessage,
} from "../../../packages/domain/service-availability";
import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { catalogProductSchema } from "../../../packages/domain/catalog-checkout";
import type { ContentRow } from "../../shared/public-content";
import { useCart } from "./cart-store";
import "./cart.css";
import { catalogCartSelection } from "../products/catalog-purchase-selection";

export function CartIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3h2l2.4 11.5a2 2 0 0 0 2 1.5H18a2 2 0 0 0 2-1.5L22 7H6" />
      <circle cx="10" cy="21" r="1" />
      <circle cx="18" cy="21" r="1" />
    </svg>
  );
}
export function AddToCart({
  product,
  compact = false,
  children,
  buyNow = false,
}: {
  product: ContentRow;
  compact?: boolean;
  children?: ReactNode;
  buyNow?: boolean;
}) {
  const navigate = useNavigate();
  const saving = useRef(false);
  const { change, busy, pending, loading, user, cached, online } = useCart();
  const [variant, setVariant] = useState(""),
    [quantity, setQuantity] = useState(1),
    [message, setMessage] = useState("");
  const parsed = catalogProductSchema.safeParse(product);
  if (!isPurchaseMarketActive(product.market))
    return <p role="status">{purchaseUnavailableMessage}</p>;
  if (!parsed.success || !parsed.data.weightLb) return null;
  const options = parsed.data.catalogOptions;
  const selectedQuantity = compact ? 1 : quantity;
  const valid =
    Number.isInteger(selectedQuantity) &&
    selectedQuantity >= 1 &&
    selectedQuantity <= 100 &&
    (!options.length || options.includes(variant));
  const disabled =
    !valid || loading || busy || pending || (!!user && (cached || !online));
  async function add(continueToCart: boolean) {
    if (disabled || saving.current) return;
    saving.current = true;
    setMessage("");
    try {
      const added = await change({
        action: "merge",
        items: [
          catalogCartSelection(
            product,
            selectedQuantity,
            variant,
            crypto.randomUUID(),
          ),
        ],
      });
      if (added) {
        if (continueToCart) navigate("/cart");
        else setMessage("Đã thêm vào giỏ.");
      } else setMessage("Chưa thêm được. Mở giỏ để kiểm tra và thử lại.");
    } catch {
      setMessage("Chưa thêm được. Mở giỏ để kiểm tra trước khi thử lại.");
    } finally {
      saving.current = false;
    }
  }
  return (
    <div className="cartAdd107">
      {options.length > 0 && (
        <label>
          <span>Mẫu sản phẩm</span>
          <select
            value={variant}
            disabled={busy || pending}
            onChange={(e) => {
              setVariant(e.target.value);
              setMessage("");
            }}
          >
            <option value="">Chọn mẫu</option>
            {options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      {!compact && (
        <label>
          <span>Số lượng</span>
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            value={quantity}
            disabled={busy || pending}
            onChange={(e) => {
              setQuantity(Number(e.target.value));
              setMessage("");
            }}
          />
        </label>
      )}
      <button
        type="button"
        className="cartAddButton107"
        disabled={disabled}
        onClick={() => void add(false)}
      >
        <CartIcon />
        {busy ? "Đang lưu…" : "Thêm vào giỏ"}
      </button>
      {buyNow && (
        <button
          type="button"
          className="primary"
          disabled={disabled}
          onClick={() => void add(true)}
        >
          {busy ? "Đang lưu…" : "Chọn mua và xem giỏ"}
        </button>
      )}
      {children}
      {message && (
        <p role="status">
          {message} <Link to="/cart">Xem giỏ hàng</Link>
        </p>
      )}
    </div>
  );
}

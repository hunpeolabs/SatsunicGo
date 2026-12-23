import { useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import type { User } from "firebase/auth";
import type { PurchaseCheckout } from "../../../packages/domain/purchase-checkout";
import { callService } from "../../shared/firebase";
import { LoadingState } from "../../shared/Loading";
import { useCart } from "./cart-store";
import { PurchaseJourney } from "./purchase-checkout";
import { PurchaseGateway } from "./purchase-gateway";
import {
  admitSePayForm,
  sepayNeedsExpiryRecovery,
} from "../../../packages/domain/purchase-sepay";
import type { DemoPaymentLink } from "../../../packages/domain/purchase-provider";
import { PurchaseCompletion } from "./purchase-completion";
import { PurchaseSignIn } from "./purchase-sign-in";
import "./purchase-checkout.css";
const money = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
type Receipt = {
  state: string;
  emailState?: string;
  mime?: string;
  base64?: string;
};
export function PurchasePayment({
  user,
  signIn,
}: {
  user: User | null;
  signIn: () => void;
}) {
  const { id } = useParams(),
    navigate = useNavigate(),
    [params] = useSearchParams(),
    gateway = params.get("gateway"),
    { refresh } = useCart();
  const [checkout, setCheckout] = useState<PurchaseCheckout | null>(null),
    [receipt, setReceipt] = useState<Receipt | null>(null),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(false),
    [now, setNow] = useState(Date.now),
    [error, setError] = useState("");
  const checkingFlight = useRef<number | null>(null);
  const flight = useRef(false),
    generation = useRef(0);
  async function read() {
    const gen = generation.current;
    if (checkingFlight.current === gen) return;
    checkingFlight.current = gen;
    setChecking(true);
    try {
      let c = await callService<PurchaseCheckout>("purchaseCheckout", {
        action: "status",
        id,
      });
      if (gen !== generation.current) return;
      setCheckout(c); // Keep the owned checkout visible during a provider outage.
      if (
        (c.demoPaymentLinkId ||
          (c.provider === "sepay_sandbox" && c.sepayInvoice)) &&
        ["pending", "unknown"].includes(c.state)
      ) {
        await callService(
          c.provider === "sepay_sandbox"
            ? "purchaseSePayPayment"
            : "purchaseDemoPayment",
          { action: "reconcile", id },
        );
        if (gen !== generation.current) return;
        c = await callService<PurchaseCheckout>("purchaseCheckout", {
          action: "status",
          id,
        });
      }
      if (gen === generation.current) {
        setCheckout(c);
        if (c.state === "paid" || c.state === "cancelled") void refresh();
        setError("");
      }
    } catch {
      if (gen === generation.current)
        setError(
          "Chưa kiểm tra được lượt thanh toán. Tải lại để tiếp tục với cùng mã.",
        );
    } finally {
      if (checkingFlight.current === gen) checkingFlight.current = null;
      if (gen === generation.current) {
        setChecking(false);
        setNow(Date.now());
      }
    }
  }
  useEffect(() => {
    setCheckout(null);
    setReceipt(null);
    setError("");
    setBusy(false);
    if (user && !gateway) void read();
    return () => {
      generation.current++;
    };
  }, [id, user?.uid, gateway]);
  useEffect(() => {
    if (!checkout || !["pending", "unknown"].includes(checkout.state)) return;
    const delay = checkout.expiresAt - Date.now();
    if (delay <= 0) {
      setNow(Date.now());
      return;
    }
    // Stop offering a now-expired form even if the page has remained open.
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(delay + 1, 2147483647),
    );
    return () => clearTimeout(timer);
  }, [checkout]);
  useEffect(() => {
    if (checkout?.state !== "paid" || !checkout.receiptId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    const load = async () => {
      try {
        const r = await callService<Receipt>("purchaseReceipt", {
          id: checkout.receiptId,
          download: false,
        });
        if (active) {
          setReceipt(r);
          if (r.state === "queued" || r.state === "processing") {
            if (++polls < 12) timer = setTimeout(() => void load(), 3000);
          }
        }
      } catch {
        if (active)
          setError("Chưa kiểm tra được chứng từ. Bạn có thể thử tải lại PDF.");
      }
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [checkout?.state, checkout?.receiptId]);
  async function openGateway() {
    if (
      flight.current ||
      checkingFlight.current === generation.current ||
      !checkout
    )
      return;
    if (sepayNeedsExpiryRecovery(checkout)) {
      setNow(Date.now());
      void read();
      return;
    }
    flight.current = true;
    setBusy(true);
    setError("");
    const gen = generation.current;
    try {
      if (checkout.provider === "sepay_sandbox") {
        const raw = await callService("purchaseSePayPayment", {
          id: checkout.id,
          action: "createCheckout",
        });
        if (gen !== generation.current) return;
        if (sepayNeedsExpiryRecovery(checkout)) {
          setNow(Date.now());
          void read();
          return;
        }
        const signed = admitSePayForm(raw, checkout);
        const form = document.createElement("form");
        form.action = signed.action;
        form.method = "POST";
        form.hidden = true;
        for (const [name, value] of signed.fields) {
          const field = document.createElement("input");
          field.type = "hidden";
          field.name = name;
          field.value = value;
          form.append(field);
        }
        document.body.append(form);
        try {
          form.submit();
        } finally {
          form.remove();
        }
        return;
      }
      const link = await callService<DemoPaymentLink>("purchaseDemoPayment", {
        id: checkout.id,
        action: "createLink",
      });
      if (
        gen === generation.current &&
        link.checkoutUrl ===
          `/checkout/payment/${checkout.id}?gateway=${link.paymentLinkId}`
      )
        navigate(link.checkoutUrl);
      else if (gen === generation.current)
        setError("Liên kết thanh toán chưa hợp lệ. Kiểm tra lại cùng lượt.");
    } catch {
      if (gen === generation.current) {
        setError(
          "Chưa mở được thanh toán. Kiểm tra lại cùng lượt trước khi tiếp tục.",
        );
      }
    } finally {
      flight.current = false;
      if (gen === generation.current) setBusy(false);
    }
  }
  async function reportTransfer() {
    if (
      flight.current ||
      !checkout ||
      checkout.provider !== "manual" ||
      checkout.state !== "pending"
    )
      return;
    const gen = generation.current;
    flight.current = true;
    setBusy(true);
    setError("");
    try {
      await callService("reportManualTransfer", { id: checkout.id }, "inline");
      if (gen === generation.current) await read();
    } catch (cause) {
      if (gen === generation.current) setError((cause as Error).message);
    } finally {
      flight.current = false;
      if (gen === generation.current) setBusy(false);
    }
  }
  async function download() {
    if (flight.current || !checkout?.receiptId) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const gen = generation.current;
    try {
      const r = await callService<Receipt>("purchaseReceipt", {
        id: checkout.receiptId,
        download: true,
      });
      if (gen !== generation.current) return;
      if (!r.base64) {
        setReceipt(r);
        setError(
          r.state === "failed"
            ? "Chứng từ cần được vận hành xử lý lại. Khoản thanh toán vẫn đã ghi nhận."
            : "Chứng từ đang xử lý. Thử tải lại sau.",
        );
        return;
      }
      const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)),
        url = URL.createObjectURL(
          new Blob([bytes], { type: "application/pdf" }),
        ),
        a = document.createElement("a");
      a.href = url;
      a.download = `SatsunicGo-${checkout.receiptId}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setReceipt(r);
    } catch {
      if (gen === generation.current)
        setError(
          "Chưa tải được chứng từ PDF. Kiểm tra tài khoản và thử lại sau.",
        );
    } finally {
      flight.current = false;
      if (gen === generation.current) setBusy(false);
    }
  }
  const expiryRecovery = checkout
    ? sepayNeedsExpiryRecovery(checkout, now)
    : false;
  if (!user)
    return (
      <section className="page purchaseCheckout">
        <h1>Thanh toán</h1>
        <PurchaseSignIn signIn={signIn} />
      </section>
    );
  if (gateway && id)
    return (
      <PurchaseGateway
        key={`${user.uid}-${id}-${gateway}`}
        id={id}
        linkId={gateway}
      />
    );
  return (
    <section className="page purchaseCheckout purchasePayment">
      <Link
        to={
          checkout?.sourceOrderId
            ? `/account/orders/${checkout.sourceOrderId}`
            : "/cart"
        }
        className="purchaseBack"
      >
        {checkout?.purpose === "balance" ? "← Đơn hàng" : "← Giỏ hàng"}
      </Link>
      {checkout?.state !== "paid" && (
        <>
          <header className="purchaseHeader">
            <h1>Thanh toán</h1>
          </header>
          <PurchaseJourney current={3} />
        </>
      )}
      {error && checkout?.state !== "paid" && (
        <div className="purchaseError" role="alert">
          {error}
        </div>
      )}
      {!checkout ? (
        <>
          <LoadingState>Đang kiểm tra thanh toán…</LoadingState>
          <button disabled={busy || checking} onClick={() => void read()}>
            Kiểm tra lại
          </button>
        </>
      ) : checkout.state === "paid" ? (
        <PurchaseCompletion
          checkout={checkout}
          receiptState={receipt?.state}
          busy={busy}
          error={error}
          onDownload={() => void download()}
        />
      ) : (
        <div className="purchaseCard" data-payment-state={checkout.state}>
          <div className="paymentSummary">
            <div className="paymentStatusRow">
              <span className="paymentStatusIcon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {checkout.state === "cancelled" ? (
                    <path d="m8 8 8 8m0-8-8 8" />
                  ) : checkout.state === "review_required" ? (
                    <>
                      <path d="M12 7v6m0 4h.01" />
                      <circle cx="12" cy="12" r="9" />
                    </>
                  ) : (
                    <>
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </>
                  )}
                </svg>
              </span>
              <h2 aria-live="polite">
                {checkout.state === "cancelled"
                  ? "Đã hủy thanh toán"
                  : checkout.state === "review_required"
                    ? "Cần đối chiếu thanh toán"
                    : checkout.state === "unknown"
                      ? "Chưa xác nhận thanh toán"
                      : "Chờ thanh toán"}
              </h2>
              {["demo", "sepay_sandbox"].includes(checkout.provider) && (
                <span className="paymentTestBadge">
                  Thanh toán thử · Không thu tiền thật
                </span>
              )}
            </div>
            <p className="paymentAmount">{money(checkout.total)}</p>
            <ul className="paymentProducts">
              {checkout.lines.map((l) => (
                <li key={l.lineId}>
                  <span>
                    {l.name} × {l.quantity}
                  </span>
                  <span>{money(l.total)}</span>
                </li>
              ))}
            </ul>
            {checkout.paymentMethod === "BANK_TRANSFER" && (
              <div className="paymentSelectedMethod">
                <span className="paymentMethodGlyph" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  >
                    <path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h3v3h3v3h-6z" />
                  </svg>
                </span>
                <span>QR chuyển khoản ngân hàng</span>
              </div>
            )}
          </div>
          {checkout.state === "cancelled" ? (
            <>
              <p role="status">
                {checkout.purpose === "balance"
                  ? "Khoản còn thiếu vẫn được giữ trong đơn."
                  : "Các món vẫn ở trong giỏ."}
              </p>
              <Link
                to={
                  checkout.sourceOrderId
                    ? `/account/orders/${checkout.sourceOrderId}`
                    : "/cart"
                }
              >
                {checkout.purpose === "balance"
                  ? "Quay lại đơn hàng"
                  : "Quay lại giỏ hàng"}
              </Link>
            </>
          ) : checkout.state === "review_required" ? (
            <p role="alert">
              {checkout.receivedAmount !== undefined
                ? `Đã nhận ${money(checkout.receivedAmount)}. `
                : ""}
              Khoản tiền cần đối chiếu trước khi phân bổ. Giữ mã thanh toán này
              và liên hệ hỗ trợ; không thanh toán lại khoản này.
            </p>
          ) : (
            <>
              {expiryRecovery ? (
                <div role="status">
                  <h2>Lượt thanh toán cần kiểm tra</h2>
                  <p>
                    Đã hết thời gian mở thanh toán. Kết quả vẫn cần được xác
                    minh; giỏ hàng hoặc khoản trả thêm đang được giữ để đối
                    chiếu.
                  </p>
                  <p>
                    Kiểm tra lại trạng thái hoặc liên hệ hỗ trợ và gửi mã thanh
                    toán ở trên. Chưa tạo lượt khác hay chuyển thêm tiền khi kết
                    quả chưa rõ.
                  </p>
                  <Link to="/support">Liên hệ hỗ trợ thanh toán</Link>
                </div>
              ) : (
                <p role="status">
                  {checkout.state === "unknown"
                    ? checkout.purpose === "balance"
                      ? "Kết quả chưa rõ. Khoản trả thêm được giữ để đối chiếu cùng lượt; không tạo khoản khác."
                      : "Kết quả chưa rõ. Giỏ được giữ để đối chiếu cùng lượt; không tạo khoản khác."
                    : checkout.transferReportedAt
                      ? "Đã báo chuyển khoản. Đang chờ nhân viên xác nhận."
                      : "Đang chờ thanh toán."}
                </p>
              )}
              {checkout.provider === "manual" && checkout.manualBank && (
                <section
                  className="manualTransferDetails"
                  aria-label="Thông tin chuyển khoản"
                >
                  <h2>Chuyển khoản ngân hàng</h2>
                  <dl>
                    <div>
                      <dt>Ngân hàng</dt>
                      <dd>{checkout.manualBank.bankName}</dd>
                    </div>
                    <div>
                      <dt>Chủ tài khoản</dt>
                      <dd>{checkout.manualBank.bankHolder}</dd>
                    </div>
                    <div>
                      <dt>Số tài khoản</dt>
                      <dd>{checkout.manualBank.bankAccount}</dd>
                    </div>
                    <div>
                      <dt>Số tiền cần chuyển</dt>
                      <dd>{money(checkout.total)}</dd>
                    </div>
                    <div>
                      <dt>Nội dung chuyển khoản</dt>
                      <dd>
                        <code>{checkout.transferNote}</code>
                      </dd>
                    </div>
                  </dl>
                  <p>
                    Chuyển đúng 100% số tiền và nội dung trên. Sau khi đối
                    chiếu, nhân viên sẽ xác nhận thanh toán và tiến hành mua hộ.
                  </p>
                  {checkout.transferReportedAt ? (
                    <p role="status">Đã gửi thông báo chuyển khoản.</p>
                  ) : (
                    <button
                      className="primary"
                      type="button"
                      disabled={busy || checking}
                      onClick={() => void reportTransfer()}
                    >
                      {busy ? "Đang gửi…" : "Tôi đã chuyển khoản"}
                    </button>
                  )}
                  <Link to="/support">Liên hệ hỗ trợ</Link>
                </section>
              )}
              {["demo", "sepay_sandbox"].includes(checkout.provider) && (
                <>
                  <p className="purchaseHint">
                    {checkout.provider === "sepay_sandbox"
                      ? "QR chuyển khoản qua SePay sandbox. Đây là thanh toán thử, không thu tiền thật."
                      : "Thanh toán demo trên môi trường thử, không thu tiền thật."}
                  </p>
                  {!expiryRecovery && (
                    <div className="purchaseActions">
                      <button
                        className="primary"
                        disabled={busy || checking}
                        onClick={() =>
                          checkout.provider === "sepay_sandbox" &&
                          checkout.state === "unknown"
                            ? void read()
                            : void openGateway()
                        }
                      >
                        {checking
                          ? "Đang kiểm tra thanh toán…"
                          : busy
                            ? "Đang mở thanh toán…"
                            : checkout.state === "unknown"
                              ? "Tiếp tục kiểm tra thanh toán"
                              : "Tiếp tục thanh toán"}
                      </button>
                    </div>
                  )}
                </>
              )}
              <button disabled={busy || checking} onClick={() => void read()}>
                {checking
                  ? "Đang kiểm tra trạng thái…"
                  : "Kiểm tra lại trạng thái"}
              </button>
            </>
          )}
          <details className="paymentDetails">
            <summary>Chi tiết thanh toán</summary>
            <p>
              {checkout.purpose === "balance"
                ? "Thanh toán thêm"
                : "Thanh toán đơn hàng"}
            </p>
            <dl>
              <dt>Mã thanh toán</dt>
              <dd>{checkout.id}</dd>
            </dl>
            <Link to="/support">Liên hệ hỗ trợ</Link>
          </details>
        </div>
      )}
    </section>
  );
}

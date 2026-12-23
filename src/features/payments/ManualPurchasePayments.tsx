import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { callService } from "../../shared/firebase";
import type { CheckoutLine } from "../../../packages/domain/purchase-checkout";

type Row = {
  id: string;
  total: number;
  transferNote: string;
  transferReportedAt?: number;
  createdAt: number;
  recipient: string;
  lines: CheckoutLine[];
};
const vnd = (amount: number) => `${amount.toLocaleString("vi-VN")} ₫`;
export function ManualPurchasePayments({
  onChange,
}: {
  onChange?: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Row | null>(null);
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState<Row | null>(null);
  const [error, setError] = useState("");
  async function load() {
    setBusy(true);
    setError("");
    try {
      const result = await callService<{ rows: Row[] }>(
        "manualPurchasePayments",
        { action: "list" },
        "inline",
      );
      setRows(result.rows.sort((a, b) => b.createdAt - a.createdAt));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount"));
    if (amount !== selected.total || form.get("checked") !== "on") {
      setError("Xác nhận đã nhận đúng toàn bộ số tiền của đơn.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await callService<{ state: string }>(
        "manualPurchasePayments",
        {
          action: "confirm",
          id: selected.id,
          amount,
          reference: String(form.get("reference")).trim(),
        },
        "inline",
      );
      if (result.state !== "paid") {
        setError("Giao dịch cần đối soát. Chưa tạo đơn mua hộ.");
        await load();
        return;
      }
      setConfirmed(selected);
      setSelected(null);
      setMessage("Đã xác nhận thanh toán. Đơn mua hộ đã sẵn sàng để xử lý.");
      onChange?.();
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    if (
      !selected ||
      busy ||
      !window.confirm(
        "Chỉ hủy nếu đã đối chiếu và chưa nhận tiền. Hủy lượt này?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await callService(
        "manualPurchasePayments",
        { action: "cancel", id: selected.id },
        "inline",
      );
      setSelected(null);
      setMessage("Đã hủy lượt chuyển khoản. Khách hàng có thể đặt lại.");
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="commerceCard manualPayments"
      aria-label="Chuyển khoản chờ xác nhận"
    >
      <div className="commercePageTitle">
        <div>
          <h2>Chuyển khoản chờ xác nhận</h2>
          <p>Kiểm tra sao kê và xác nhận đủ tiền theo nội dung chuyển khoản.</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          Tải lại
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {confirmed && (
        <p>
          {confirmed.lines.map((line) => (
            <Link
              key={line.orderId}
              to={`/crm/orders/all?view=workbench&order=${line.orderId}`}
            >
              {line.name} · Xử lý đơn{" "}
            </Link>
          ))}
        </p>
      )}
      {rows === null ? (
        <p>{busy ? "Đang tải chuyển khoản…" : "Chưa tải được danh sách."}</p>
      ) : rows.length === 0 ? (
        <p>Không có chuyển khoản đang chờ.</p>
      ) : (
        <div className="manualPaymentList">
          {rows.map((row) => (
            <article key={row.id}>
              <div>
                <strong>{row.recipient}</strong>
                <p>
                  {row.lines
                    .map((line) => `${line.name} × ${line.quantity}`)
                    .join(", ")}
                </p>
                <small>Nội dung chuyển khoản · {row.transferNote}</small>
                <p>
                  {row.transferReportedAt
                    ? "Khách đã báo chuyển khoản"
                    : "Chưa có thông báo từ khách"}
                </p>
              </div>
              <strong>{vnd(row.total)}</strong>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelected(row);
                  setError("");
                }}
              >
                Đối chiếu
              </button>
            </article>
          ))}
        </div>
      )}
      {selected && (
        <form className="form" onSubmit={(event) => void confirm(event)}>
          <h3>Xác nhận {selected.transferNote}</h3>
          <p>Số tiền cần nhận {vnd(selected.total)}</p>
          <label>
            <span className="formLabelText">
              Số tiền đã nhận (₫){" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input required type="number" name="amount" min="1" step="1" />
          </label>
          <label>
            <span className="formLabelText">
              Mã giao dịch trên sao kê{" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input required name="reference" minLength={3} maxLength={100} />
          </label>
          <label>
            <input type="checkbox" required name="checked" /> Đã đối chiếu sao
            kê, đúng mã đơn và đủ số tiền.{" "}
            <span className="requiredMark" aria-hidden="true">
              *
            </span>
          </label>
          <div>
            <button className="primary" type="submit" disabled={busy}>
              {busy ? "Đang xác nhận…" : "Xác nhận đã nhận tiền"}
            </button>{" "}
            <button
              type="button"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              Đóng
            </button>{" "}
            <button type="button" disabled={busy} onClick={() => void cancel()}>
              Hủy lượt chưa nhận tiền
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

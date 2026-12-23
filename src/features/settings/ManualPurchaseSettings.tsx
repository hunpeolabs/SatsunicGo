import { useEffect, useState, type FormEvent } from "react";
import { callService } from "../../shared/firebase";
import {
  manualPurchaseConfigSchema,
  defaultPurchaseFees,
  type ManualPurchaseConfig,
} from "../../../packages/domain/us-purchase";

type Response = {
  version: number;
  config: ManualPurchaseConfig | null;
  usdRate?: { numerator: number; denominator: number } | null;
};
export function ManualPurchaseSettings() {
  const [data, setData] = useState<Response | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [rate, setRate] = useState("");
  const [service, setService] = useState("");
  const [shipping, setShipping] = useState("");
  async function load() {
    setBusy(true);
    setError("");
    try {
      const result = await callService<Response>(
        "manualPurchaseSettings",
        { action: "read" },
        "inline",
      );
      const usd =
        result.config?.usdRateVnd ??
        (result.usdRate
          ? Math.ceil(
              (result.usdRate.numerator * 100) / result.usdRate.denominator,
            )
          : 0);
      setData(result);
      setRate(usd ? String(usd) : "");
      setService(
        result.config
          ? String(result.config.serviceFeeVnd)
          : usd
            ? String(defaultPurchaseFees(usd).serviceFeeVnd)
            : "",
      );
      setShipping(
        result.config
          ? String(result.config.shippingPerLbVnd)
          : usd
            ? String(defaultPurchaseFees(usd).shippingPerLbVnd)
            : "",
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !data) return;
    const form = new FormData(event.currentTarget);
    const config = manualPurchaseConfigSchema.safeParse({
      usdRateVnd: Number(rate),
      serviceFeeVnd: Number(service),
      shippingPerLbVnd: Number(shipping),
      bankName: form.get("bankName"),
      bankAccount: form.get("bankAccount"),
      bankHolder: form.get("bankHolder"),
      messengerUrl: form.get("messengerUrl"),
      zaloUrl: form.get("zaloUrl"),
    });
    if (!config.success) {
      setError("Kiểm tra tỷ giá, phí, thông tin ngân hàng và đường dẫn chat.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await callService<Response>(
        "manualPurchaseSettings",
        { action: "save", expectedVersion: data.version, config: config.data },
        "inline",
      );
      setData(result);
      setNotice("Đã lưu cấu hình mua hộ Mỹ.");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel crmPolicy">
      <h2>Phí mua hộ và chuyển khoản</h2>
      <p>
        Giá hàng và phí đều tính bằng VND. Phí mua hộ áp dụng một lần cho cả
        đơn. Phí gửi tính trên tổng cân nặng (lb).
      </p>
      {error && (
        <p role="alert" className="error">
          {error}{" "}
          <button type="button" disabled={busy} onClick={() => void load()}>
            Tải lại
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data ? (
        <p role="status">
          {busy ? "Đang tải cấu hình…" : "Chưa tải được cấu hình."}
        </p>
      ) : (
        <form
          className="form"
          key={data.version}
          onSubmit={(event) => void save(event)}
        >
          <label>
            <span className="formLabelText">
              Tỷ giá tham chiếu VND / USD{" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input
              required
              type="number"
              min="1"
              max="1000000000"
              step="1"
              value={rate}
              onChange={(event) => setRate(event.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy || !Number(rate)}
            onClick={() => {
              setService(
                String(defaultPurchaseFees(Number(rate)).serviceFeeVnd),
              );
              setShipping(
                String(defaultPurchaseFees(Number(rate)).shippingPerLbVnd),
              );
            }}
          >
            Áp dụng phí tương đương 12,99 USD/đơn và 5 USD/lb
          </button>
          <label>
            <span className="formLabelText">
              Phí mua hộ (₫ / đơn){" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input
              required
              type="number"
              min="0"
              step="1"
              value={service}
              onChange={(event) => setService(event.target.value)}
            />
          </label>
          <label>
            <span className="formLabelText">
              Phí gửi (₫ / lb){" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input
              required
              type="number"
              min="1"
              step="1"
              value={shipping}
              onChange={(event) => setShipping(event.target.value)}
            />
          </label>
          <h3>Tài khoản nhận chuyển khoản</h3>
          <label>
            <span className="formLabelText">
              Ngân hàng{" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input
              required
              name="bankName"
              maxLength={100}
              defaultValue={data.config?.bankName}
            />
          </label>
          <label>
            <span className="formLabelText">
              Số tài khoản{" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input
              required
              name="bankAccount"
              maxLength={40}
              defaultValue={data.config?.bankAccount}
            />
          </label>
          <label>
            <span className="formLabelText">
              Chủ tài khoản{" "}
              <span className="requiredMark" aria-hidden="true">
                *
              </span>
            </span>
            <input
              required
              name="bankHolder"
              maxLength={120}
              defaultValue={data.config?.bankHolder}
            />
          </label>
          <h3>Liên hệ người mua hộ</h3>
          <label>
            Messenger (https://m.me/…)
            <input
              type="url"
              name="messengerUrl"
              defaultValue={data.config?.messengerUrl ?? ""}
            />
          </label>
          <label>
            Zalo (https://zalo.me/…)
            <input
              type="url"
              name="zaloUrl"
              defaultValue={data.config?.zaloUrl ?? ""}
            />
          </label>
          <button className="primary" disabled={busy} type="submit">
            {busy ? "Đang lưu…" : "Lưu cấu hình mua hộ"}
          </button>
        </form>
      )}
    </section>
  );
}

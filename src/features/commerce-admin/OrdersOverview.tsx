import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { csvCell, stageLabels, type Order } from "../../../packages/domain";
import { ManualPurchasePayments } from "../payments/ManualPurchasePayments";
import { callService } from "../../shared/firebase";
function orderType(order: Order, showMoney: boolean) {
  return !showMoney
    ? "—"
    : order.upfront
      ? "Mua hộ trả trước"
      : order.purchaseKind === "catalog"
        ? "Sản phẩm danh mục"
        : "Mua hộ theo yêu cầu";
}
function payable(order: Order) {
  if (order.finalApproved || order.purchaseKind === "catalog")
    return order.finalTotal;
  if (order.upfront) return order.upfront.initialTotal;
  return undefined;
}
function money(value: number | undefined) {
  return value === undefined ? "—" : `${value.toLocaleString("vi-VN")} ₫`;
}
export function OrdersOverview({ roles }: { roles: string[] }) {
  const [params, setParams] = useSearchParams(),
    [search, setSearch] = useState(params.get("search") ?? ""),
    [stage, setStage] = useState(params.get("stage") ?? ""),
    [type, setType] = useState(params.get("type") ?? ""),
    [market, setMarket] = useState(params.get("market") ?? ""),
    [from, setFrom] = useState(params.get("from") ?? ""),
    [to, setTo] = useState(params.get("to") ?? ""),
    [rows, setRows] = useState<Order[] | null>(null),
    [error, setError] = useState(""),
    [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [next, setNext] = useState<string | null>(null),
    [revision, setRevision] = useState(0);
  const showMoney = roles.some((role) =>
    ["OWNER", "OPERATIONS_MANAGER", "BUYER", "FINANCE", "SUPPORT"].includes(
      role,
    ),
  );
  const selectedId = params.get("id");
  useEffect(() => {
    let current = true;
    setRows(null);
    setError("");
    const id = selectedId;
    void callService<{ rows: Order[]; next: string | null }>(
      "listWork",
      { kind: "orders", ...(id ? { id } : cursor ? { after: cursor } : {}) },
      "inline",
    ).then(
      (result) => {
        if (current) {
          setRows(result.rows);
          setNext(result.next);
        }
      },
      (cause) => {
        if (current) setError((cause as Error).message);
      },
    );
    return () => {
      current = false;
    };
  }, [cursor, revision, selectedId]);
  const filtered = (rows ?? []).filter((order) => {
    const term = search.trim().toLocaleLowerCase("vi-VN");
    return (
      (!term ||
        [
          order.id,
          order.ownerId,
          ...(order.items ?? []).map((item) => item.name),
        ].some((value) => value?.toLocaleLowerCase("vi-VN").includes(term))) &&
      (!stage || order.stage === stage) &&
      (!type || orderType(order, showMoney) === type) &&
      (!market || order.market === market) &&
      (!from ||
        order.createdAt >= new Date(`${from}T00:00:00+07:00`).getTime()) &&
      (!to ||
        order.createdAt < new Date(`${to}T00:00:00+07:00`).getTime() + 86400000)
    );
  });
  function changeFilter(key: string, value: string) {
    const updated = new URLSearchParams(params);
    if (value) updated.set(key, value);
    else updated.delete(key);
    setParams(updated, { replace: true });
  }
  function exportPage() {
    const headings = [
      "Mã đơn",
      "Khách hàng",
      "Mặt hàng",
      "Loại",
      "Thị trường",
      "Trạng thái",
      "Ngày tạo",
      ...(showMoney ? ["Giá trị mua đã xác định", "Tiền thực thu ròng"] : []),
    ];
    const data = filtered.map((order) => [
      order.id,
      order.ownerId,
      order.items?.map((item) => item.name).join("; ") ?? "",
      orderType(order, showMoney),
      order.market,
      stageLabels[order.stage],
      new Date(order.createdAt).toLocaleString("vi-VN"),
      ...(showMoney
        ? [
            money(payable(order)),
            money((order.collected ?? 0) - (order.refunded ?? 0)),
          ]
        : []),
    ]);
    const csv = [headings, ...data]
      .map((line) =>
        line.map((value) => csvCell(String(value ?? ""))).join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
        new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
      ),
      anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "don-hang.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section>
      <div className="commercePageTitle">
        <div>
          <h1>Đơn hàng mua hộ</h1>
          <p>
            Danh sách đơn theo phạm vi được cấp. Chọn đơn để xử lý và xem giao
            dịch.
          </p>
        </div>
        <div className="commerceTools">
          <Link to="/crm/orders/all?view=workbench">Hàng đợi xử lý</Link>
          <Link to="/crm/orders/board">Bảng trạng thái</Link>
          {roles.some((role) =>
            ["OWNER", "OPERATIONS_MANAGER"].includes(role),
          ) && (
            <Link
              className="commercePrimary"
              to="/crm/orders/stock-sales?new=1"
            >
              Tạo đơn bán từ kho
            </Link>
          )}
        </div>
      </div>
      {roles.some((role) => ["OWNER", "FINANCE"].includes(role)) && (
        <ManualPurchasePayments
          onChange={() => setRevision((value) => value + 1)}
        />
      )}
      <div className="commerceCard">
        <form
          className="commerceFilter"
          onSubmit={(event) => {
            event.preventDefault();
            setCursor(undefined);
            setHistory([]);
            const updated = new URLSearchParams(params);
            if (search.trim()) updated.set("id", search.trim());
            else updated.delete("id");
            updated.delete("search");
            setParams(updated);
          }}
        >
          <input
            aria-label="Tìm trong trang hoặc mã đơn"
            placeholder="Tên hàng, mã khách, mã đơn…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              changeFilter("search", event.target.value);
            }}
          />
          <button
            type="submit"
            disabled={!/^[A-Za-z0-9-]{1,80}$/.test(search.trim())}
          >
            Tìm theo mã đơn
          </button>
          {params.get("id") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                changeFilter("id", "");
              }}
            >
              Xóa mã đơn
            </button>
          )}
          <select
            aria-label="Trạng thái"
            value={stage}
            onChange={(event) => {
              setStage(event.target.value);
              changeFilter("stage", event.target.value);
            }}
          >
            <option value="">Mọi trạng thái</option>
            {Object.entries(stageLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          {showMoney && (
            <select
              aria-label="Loại đơn"
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                changeFilter("type", event.target.value);
              }}
            >
              <option value="">Mọi loại</option>
              {[
                "Mua hộ trả trước",
                "Sản phẩm danh mục",
                "Mua hộ theo yêu cầu",
              ].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          )}
          <select
            aria-label="Thị trường"
            value={market}
            onChange={(event) => {
              setMarket(event.target.value);
              changeFilter("market", event.target.value);
            }}
          >
            <option value="">Mọi thị trường</option>
            {["US", "JP", "KR"].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <label>
            Từ ngày{" "}
            <input
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                changeFilter("from", event.target.value);
              }}
            />
          </label>
          <label>
            Đến ngày{" "}
            <input
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                changeFilter("to", event.target.value);
              }}
            />
          </label>
        </form>
        {error ? (
          <p role="alert">
            {error}{" "}
            <button type="button" onClick={() => setRevision((n) => n + 1)}>
              Thử lại
            </button>
          </p>
        ) : !rows ? (
          <p role="status" className="commerceEmpty">
            Đang tải đơn…
          </p>
        ) : filtered.length ? (
          <div className="commerceTableScroll">
            <table>
              <thead>
                <tr>
                  <th>Mặt hàng</th>
                  <th>Khách hàng</th>
                  <th>Loại</th>
                  <th>Trạng thái</th>
                  <th>Ngày tạo</th>
                  {showMoney && (
                    <>
                      <th>Giá trị mua đã xác định</th>
                      <th>Tiền thực thu ròng</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link
                        to={`/crm/orders/all?order=${encodeURIComponent(order.id)}`}
                      >
                        {order.items?.[0]?.name ?? order.id}
                      </Link>
                      <small>
                        {order.id} · {order.market}
                      </small>
                    </td>
                    <td>
                      {roles.some((role) =>
                        ["OWNER", "OPERATIONS_MANAGER", "SUPPORT"].includes(
                          role,
                        ),
                      ) ? (
                        <Link
                          to={`/crm/customers/shoppers/${encodeURIComponent(order.ownerId)}`}
                        >
                          {order.ownerId}
                        </Link>
                      ) : (
                        order.ownerId
                      )}
                    </td>
                    <td>{orderType(order, showMoney)}</td>
                    <td>
                      <span className="commerceStatus">
                        {stageLabels[order.stage]}
                      </span>
                      {order.hold && <small>Đang tạm giữ</small>}
                    </td>
                    <td>
                      {new Date(order.createdAt).toLocaleDateString("vi-VN")}
                    </td>
                    {showMoney && (
                      <>
                        <td>{money(payable(order))}</td>
                        <td>
                          {money(
                            (order.collected ?? 0) - (order.refunded ?? 0),
                          )}
                          {order.paymentStatus === "paid" && (
                            <small>Đã xác nhận chuyển khoản</small>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="commerceEmpty">Chưa có đơn phù hợp trong trang.</p>
        )}
        <div className="commercePagination">
          <span>
            {filtered.length} đơn trong trang · Bộ lọc áp dụng trên trang hiện
            tại
          </span>
          {filtered.length > 0 && (
            <button type="button" onClick={exportPage}>
              Xuất trang CSV
            </button>
          )}
          <button
            type="button"
            disabled={!history.length}
            onClick={() => {
              setCursor(history.at(-1));
              setHistory((old) => old.slice(0, -1));
            }}
          >
            Trang trước
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => {
              setHistory((old) => [...old, cursor]);
              setCursor(next ?? undefined);
            }}
          >
            Trang sau
          </button>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Tải lại
          </button>
        </div>
      </div>
    </section>
  );
}

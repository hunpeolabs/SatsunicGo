import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { callService } from "../../shared/firebase";
import type { CommerceTrendDay } from "../../../packages/domain/commerce-reporting";
import { CommerceCharts, CommerceKpis } from "./CommerceCharts";
import "./commerce-visuals.css";
import {
  csvCell,
  stageLabels,
  type Order,
  type Stage,
} from "../../../packages/domain";

export type StockRow = {
  id: string;
  name: string;
  code: string;
  unit: string;
  supplierId: string;
  reorderQuantity: number;
  reorderLevel: number;
  onHand: number;
  reserved: number;
  available: number;
  quarantined: number;
  onOrder: number;
  soldUnits: number;
  daysCover: number | null;
};
export type Report = {
  asOf: number;
  truncated: boolean;
  stock: StockRow[];
  countAccuracy: number | null;
  goalVnd: number | null;
  expiryAlertDays: number | null;
  expiring: { id: string; name: string }[];
  sales: {
    orders: number;
    reconciledVnd: number;
    refundedVnd: number;
    averageVnd: number | null;
    delivered: number;
    businessOrders: number;
    businessCustomers: number;
    hours: { start: number; orders: number }[];
    daily?: CommerceTrendDay[];
    statuses?: { status: string; orders: number }[];
    channels: { channel: string; orders: number; reconciledVnd: number }[];
  };
  expired: { id: string; name: string }[];
  held: { id: string; name: string }[];
  inTransit: number;
};
const money = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
function DashboardViews() {
  return (
    <div className="commerceDashboardViews">
      <span aria-current="page">Thương mại & kho</span>
      <Link to="/crm/dashboard/overview?tab=customers">Website & mua hộ ↗</Link>
      <Link to="/crm/dashboard/overview?tab=operations">Hàng đợi xử lý ↗</Link>
    </div>
  );
}

export function CommerceReport({
  mode,
  compact = false,
  dashboard = false,
}: {
  compact?: boolean;
  dashboard?: boolean;
  mode: "overview" | "sales" | "stock" | "alerts";
}) {
  const [days, setDays] = useState(30),
    [revision, setRevision] = useState(0),
    [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setReport(null);
    setError("");
    const now = Date.now();
    void callService<Report>(
      "commerceReports",
      { from: now - days * 86400000, to: now },
      "inline",
    ).then(
      (value) => {
        if (current) setReport(value);
      },
      (cause) => {
        if (current) setError((cause as Error).message);
      },
    );
    return () => {
      current = false;
    };
  }, [days, revision]);
  const title = {
    overview: dashboard ? "Tổng quan" : "Vận hành kho",
    sales: "Doanh số từ kho",
    stock: "Sức khỏe hàng tồn",
    alerts: "Cảnh báo vận hành",
  }[mode];
  if (error)
    return (
      <section className="commerceReport">
        <div className="commercePageTitle">
          <div>{compact ? <h2>{title}</h2> : <h1>{title}</h1>}</div>
        </div>
        {dashboard && <DashboardViews />}
        <div className="commerceCard">
          <p role="alert">{error}</p>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Thử lại
          </button>
        </div>
      </section>
    );
  if (!report)
    return (
      <section className="commerceReport" aria-busy="true">
        <div className="commercePageTitle">
          <div>
            {compact ? <h2>{title}</h2> : <h1>{title}</h1>}
            <p role="status">Đang tải báo cáo…</p>
          </div>
        </div>
        {dashboard && <DashboardViews />}
        <div className="commerceVisualMetrics" aria-hidden="true">
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="commerceVizSkeleton commerceVizSkeletonMetric"
            />
          ))}
        </div>
        <div className="commerceVizGrid" aria-hidden="true">
          <div className="commerceVizSkeleton commerceVizSkeletonChart" />
          <div className="commerceVizSkeleton commerceVizSkeletonChart" />
        </div>
      </section>
    );
  const shortages = report.stock.filter(
      (row) => row.available <= row.reorderLevel,
    ),
    stock = mode === "alerts" ? shortages : report.stock;
  const reorderGroups = new Map<
    string,
    { skuId: string; quantity: number }[]
  >();
  for (const row of shortages)
    if (row.supplierId && row.reorderQuantity > row.onOrder) {
      const lines = reorderGroups.get(row.supplierId) ?? [];
      lines.push({
        skuId: row.id,
        quantity: row.reorderQuantity - row.onOrder,
      });
      reorderGroups.set(row.supplierId, lines);
    }
  function exportReport() {
    const header =
      mode === "sales"
        ? ["Kênh bán", "Số đơn", "Đã đối soát (VND)"]
        : [
            "SKU",
            "Tên hàng",
            "Tồn",
            "Giữ",
            "Khả dụng",
            "Đang đặt",
            "Cách ly",
            "Đã giao trong kỳ",
            "Ngày đủ hàng ước tính",
          ];
    const rows =
      mode === "sales"
        ? report!.sales.channels.map((channel) => [
            channel.channel,
            channel.orders,
            channel.reconciledVnd,
          ])
        : stock.map((row) => [
            row.code,
            row.name,
            row.onHand,
            row.reserved,
            row.available,
            row.onOrder,
            row.quarantined,
            row.soldUnits,
            row.daysCover ?? "",
          ]);
    const csv = [header, ...rows]
      .map((line) => line.map((value) => csvCell(String(value))).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bao-cao-${mode}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="commerceReport">
      <div className="commercePageTitle commerceReportTitle">
        <div>
          {compact ? <h2>{title}</h2> : <h1>{title}</h1>}
          {dashboard && (
            <p className="commerceReportSubtitle">
              Theo dõi đơn hàng, doanh số và tình trạng kho.
            </p>
          )}
          <p>
            Cập nhật{" "}
            {new Date(report.asOf).toLocaleString("vi-VN", {
              timeZone: "Asia/Ho_Chi_Minh",
            })}
            {report.truncated ? " · Mẫu tối đa 500 hồ sơ mỗi loại" : ""}
          </p>
        </div>
        <div className="commerceTools">
          <label>
            Khoảng doanh số{" "}
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              <option value={7}>7 ngày</option>
              <option value={30}>30 ngày</option>
              <option value={90}>90 ngày</option>
            </select>
          </label>
          <button type="button" onClick={exportReport}>
            Xuất báo cáo CSV
          </button>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Tải lại
          </button>
        </div>
      </div>
      {dashboard && <DashboardViews />}
      {report.truncated && (
        <p role="status" className="commerceNotice">
          Dữ liệu vượt giới hạn báo cáo, các số liệu dưới đây chỉ phản ánh phần
          đã đọc.
        </p>
      )}
      <CommerceKpis
        report={report}
        stockOnly={mode === "stock" || mode === "alerts"}
      />
      <CommerceCharts key={`${mode}-${days}`} report={report} mode={mode} />
      {mode === "sales" && (
        <div className="commerceCard commerceSalesSummary">
          <h2>Đối soát và khách hàng</h2>
          <dl className="commerceDetails">
            <div>
              <dt>Giá trị trung bình đơn đã đối soát</dt>
              <dd>
                {report.sales.averageVnd === null
                  ? "—"
                  : money(report.sales.averageVnd)}
              </dd>
            </div>
            <div>
              <dt>Hoàn tiền đã đối soát</dt>
              <dd>{money(report.sales.refundedVnd)}</dd>
            </div>
            <div>
              <dt>Thu ròng theo nhóm đơn trong kỳ</dt>
              <dd>
                {money(report.sales.reconciledVnd - report.sales.refundedVnd)}
              </dd>
            </div>
            <div>
              <dt>Khách hàng doanh nghiệp</dt>
              <dd>
                {report.sales.businessCustomers} khách ·{" "}
                {report.sales.businessOrders} đơn
              </dd>
            </div>
            {report.goalVnd !== null && (
              <div>
                <dt>Mục tiêu đã cấu hình</dt>
                <dd>{money(report.goalVnd)}</dd>
              </div>
            )}
          </dl>
          <h2>Mã hàng đã giao</h2>
          <div className="commerceTableScroll">
            <table>
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Đã giao</th>
                </tr>
              </thead>
              <tbody>
                {report.stock
                  .filter((row) => row.soldUnits > 0)
                  .sort((a, b) => b.soldUnits - a.soldUnits)
                  .slice(0, 10)
                  .map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link to={`/crm/products/stock?record=${row.id}`}>
                          {row.name}
                        </Link>
                      </td>
                      <td>
                        {row.soldUnits} {row.unit}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {!report.stock.some((row) => row.soldUnits > 0) && (
            <p className="commerceMuted">Chưa có hàng đã giao trong kỳ.</p>
          )}
          <p className="commerceMuted">
            Chưa có dữ liệu khu vực đủ tin cậy. Số tiền đã đối soát theo ngày
            tạo đơn; biên lợi nhuận chưa có dữ liệu giá vốn đầy đủ.
          </p>
        </div>
      )}
      {mode !== "sales" && (
        <>
          <div className="commerceCard">
            <h2>
              {mode === "alerts" ? "Hàng cần bổ sung" : "Tồn hàng theo mã"}
            </h2>
            {mode !== "alerts" && (
              <p className="commerceMuted">
                Ngày đủ hàng ước tính theo đơn tạo trong kỳ đã giao. Độ khớp các
                dòng đã kiểm kê:{" "}
                {report.countAccuracy === null
                  ? "Chưa có phiếu hoàn tất"
                  : `${(report.countAccuracy * 100).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`}
                . Giá trị tồn chưa xác định khi chưa đủ dữ liệu giá vốn.
              </p>
            )}
            {reorderGroups.size > 0 && (
              <div className="commerceTools commerceReorder">
                {[...reorderGroups].flatMap(([supplierId, items]) =>
                  Array.from(
                    { length: Math.ceil(items.length / 20) },
                    (_, index) => {
                      const lines = items.slice(index * 20, index * 20 + 20);
                      return (
                        <Link
                          key={`${supplierId}-${index}`}
                          to={`/crm/purchasing/purchase-orders?new=1&supplierId=${encodeURIComponent(supplierId)}&draftLines=${encodeURIComponent(JSON.stringify(lines))}`}
                        >
                          Lập đơn bổ sung · {lines.length} mã · {supplierId}
                        </Link>
                      );
                    },
                  ),
                )}
              </div>
            )}
            {stock.length ? (
              <div className="commerceTableScroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Mã hàng</th>
                      <th scope="col">Tồn</th>
                      <th scope="col">Giữ</th>
                      <th scope="col">Khả dụng</th>
                      <th scope="col">Đang đặt</th>
                      <th scope="col">Cách ly</th>
                      <th scope="col">Ngày đủ hàng ước tính</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stock.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link to={`/crm/products/stock?record=${row.id}`}>
                            {row.name}
                          </Link>
                          <small>
                            {row.code} · {row.unit}
                          </small>
                        </td>
                        <td>{row.onHand}</td>
                        <td>{row.reserved}</td>
                        <td>{row.available}</td>
                        <td>{row.onOrder}</td>
                        <td>{row.quarantined}</td>
                        <td>{row.daysCover ?? "—"}</td>
                        <td>
                          {row.supplierId &&
                          row.available <= row.reorderLevel ? (
                            <Link
                              to={`/crm/purchasing/purchase-orders?new=1&supplierId=${row.supplierId}&skuId=${row.id}&quantity=${row.reorderQuantity}`}
                            >
                              Lập đơn mua
                            </Link>
                          ) : (
                            <Link to="/crm/warehouses/counts">Kiểm kê</Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="commerceEmpty">
                {mode === "alerts"
                  ? "Không có cảnh báo tồn trong dữ liệu đã đọc."
                  : "Chưa có mã hàng và số dư vật lý được cấu hình."}
              </p>
            )}
          </div>
          {mode === "alerts" && (
            <div className="commerceCard">
              <h2>Lô hàng cần kiểm tra</h2>
              {report.expiryAlertDays !== null && (
                <p>Sắp hết hạn trong {report.expiryAlertDays} ngày</p>
              )}
              {[
                ...new Map(
                  [...report.expired, ...report.held, ...report.expiring].map(
                    (row) => [row.id, row],
                  ),
                ).values(),
              ].map((row) => (
                <p key={row.id}>
                  <Link to={`/crm/products/batches?record=${row.id}`}>
                    {row.name}
                  </Link>
                </p>
              ))}
              <Link to="/crm/orders/all?queue=holds">Đơn đang tạm giữ</Link> ·{" "}
              <Link to="/crm/settings/billing">Đối soát thanh toán</Link>
            </div>
          )}
        </>
      )}
    </section>
  );
}
const stageOrder: Stage[] = [
  "REQUESTED",
  "QUOTED",
  "QUOTE_ACCEPTED",
  "PURCHASING",
  "PURCHASED",
  "ORIGIN_RECEIVED",
  "PACKED",
  "READY_TO_SHIP",
  "IN_TRANSIT",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
];
export function OrderBoard() {
  const [orders, setOrders] = useState<Order[] | null>(null),
    [next, setNext] = useState<string | null>(null),
    [after, setAfter] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setOrders(null);
    setError("");
    void callService<{ rows: Order[]; next: string | null }>(
      "listWork",
      { kind: "orders", ...(after ? { after } : {}) },
      "inline",
    ).then(
      (result) => {
        if (active) {
          setOrders(result.rows);
          setNext(result.next);
        }
      },
      (cause) => {
        if (active) setError((cause as Error).message);
      },
    );
    return () => {
      active = false;
    };
  }, [after, revision]);
  return (
    <section>
      <div className="commercePageTitle">
        <div>
          <h1>Bảng xử lý đơn</h1>
          <p>Chọn đơn để kiểm tra chi tiết và thực hiện các bước được phép.</p>
        </div>
        <Link to="/crm/orders/all">Danh sách đơn</Link>
      </div>
      {error ? (
        <div role="alert">
          {error}{" "}
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Thử lại
          </button>
        </div>
      ) : !orders ? (
        <p role="status">Đang tải đơn…</p>
      ) : (
        <>
          <div className="commerceBoard">
            {stageOrder.map((stage) => (
              <section className="commerceLane" key={stage}>
                <h2>
                  {stageLabels[stage]}{" "}
                  <span>
                    {orders.filter((order) => order.stage === stage).length}
                  </span>
                </h2>
                {orders
                  .filter((order) => order.stage === stage)
                  .map((order) => (
                    <Link
                      className="commerceOrderCard"
                      key={order.id}
                      to={`/crm/orders/all?order=${encodeURIComponent(order.id)}`}
                    >
                      <strong>{order.items?.[0]?.name ?? order.id}</strong>
                      <small>{order.id}</small>
                      {order.hold && (
                        <span className="commerceNotice">Đang tạm giữ</span>
                      )}
                    </Link>
                  ))}
                {!orders.some((order) => order.stage === stage) && (
                  <p>Chưa có đơn</p>
                )}
              </section>
            ))}
          </div>
          <div className="commercePagination">
            <button
              type="button"
              disabled={!history.length}
              onClick={() => {
                setAfter(history.at(-1));
                setHistory((old) => old.slice(0, -1));
              }}
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={!next}
              onClick={() => {
                setHistory((old) => [...old, after]);
                setAfter(next ?? undefined);
              }}
            >
              Trang sau
            </button>
          </div>
        </>
      )}
    </section>
  );
}
export function HelpCenter() {
  const [search, setSearch] = useState("");
  const guides = [
    [
      "Xử lý yêu cầu mua hộ",
      "Mở đơn và kiểm tra báo giá, trạng thái thanh toán trước khi chuyển bước.",
      "/crm/orders/all",
    ],
    [
      "Đặt mua và nhập kho",
      "Tạo đơn mua, đánh dấu đã gửi, ghi nhận từng phần khi hàng đến.",
      "/crm/purchasing/purchase-orders",
    ],
    [
      "Kiểm kê tồn kho",
      "Chọn kho và mã tồn, ghi số đếm, đối chiếu số lượng trước khi hoàn tất.",
      "/crm/warehouses/counts",
    ],
    [
      "Chuyển hàng giữa vị trí",
      "Lập phiếu chuyển, xác nhận xuất tại nguồn, sau đó xác nhận nhận tại đích.",
      "/crm/warehouses/transfers",
    ],
    [
      "Đối soát và hóa đơn",
      "Kiểm tra chứng từ và giao dịch trong mục thanh toán.",
      "/crm/settings/billing",
    ],
    [
      "Hỗ trợ khách hàng",
      "Mở hội thoại để trao đổi và theo dõi kết quả.",
      "/crm/help/tickets",
    ],
  ];
  return (
    <section>
      <div className="commercePageTitle">
        <div>
          <h1>Trung tâm trợ giúp</h1>
          <p>Hướng dẫn các công việc trong SatsunicGo.</p>
        </div>
      </div>
      <input
        className="commerceSearch"
        aria-label="Tìm hướng dẫn"
        placeholder="Tìm hướng dẫn…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="commerceHelpGrid">
        {guides
          .filter((guide) =>
            guide
              .join(" ")
              .toLocaleLowerCase("vi")
              .includes(search.toLocaleLowerCase("vi")),
          )
          .map(([title, body, url]) => (
            <article className="commerceCard" key={url}>
              <h2>{title}</h2>
              <p>{body}</p>
              <Link to={url}>Mở công việc →</Link>
            </article>
          ))}
      </div>
    </section>
  );
}

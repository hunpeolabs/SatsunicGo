import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { CommerceTrendDay } from "../../../packages/domain/commerce-reporting";
import type { Report, StockRow } from "./Reports";
import { CrmIcon, type CrmIconName } from "./CrmPresentation";

const number = new Intl.NumberFormat("vi-VN");
const compactNumber = new Intl.NumberFormat("vi-VN", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const format = (value: number) => number.format(value);
const money = (value: number) => `${format(value)} ₫`;
const colors = [
  "#2854de",
  "#0e9482",
  "#d98b29",
  "#d95a68",
  "#8272c7",
  "#6f819c",
];

type Segment = { label: string; value: number; color: string };
type Metric = "orders" | "reconciled" | "net";
const metricLabels: Record<Metric, string> = {
  orders: "Số đơn",
  reconciled: "Đã đối soát",
  net: "Thu ròng",
};

function Panel({
  title,
  detail,
  action,
  className = "",
  children,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`commerceVizPanel ${className}`} aria-labelledby={id}>
      <div className="commerceVizHeader">
        <div>
          <h2 id={id}>{title}</h2>
          {detail && <p>{detail}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function VisualMetric({
  label,
  value,
  detail,
  icon,
  tone,
  to,
}: {
  label: string;
  value: string;
  detail: string;
  icon: CrmIconName;
  tone: string;
  to: string;
}) {
  return (
    <Link to={to} className={`commerceVisualMetric tone-${tone}`}>
      <div className="commerceMetricHead">
        <span>{label}</span>
        <span className="commerceMetricIcon">
          <CrmIcon name={icon} />
        </span>
      </div>
      <strong>{value}</strong>
      <div className="commerceMetricFoot">
        <small>{detail}</small>
        <span aria-hidden="true">↗</span>
      </div>
    </Link>
  );
}

export function CommerceKpis({
  report,
  stockOnly = false,
}: {
  report: Report;
  stockOnly?: boolean;
}) {
  const shortage = report.stock.filter(
    (row) => row.available <= row.reorderLevel,
  ).length;
  const sampled = report.truncated ? "Trong mẫu đã đọc" : "Trong kỳ đã chọn";
  return (
    <div className="commerceVisualMetrics">
      {!stockOnly && (
        <>
          <VisualMetric
            label="Đơn từ kho"
            value={format(report.sales.orders)}
            detail={sampled}
            icon="document"
            tone="blue"
            to="/crm/orders/stock-sales"
          />
          <VisualMetric
            label="Đã đối soát"
            value={money(report.sales.reconciledVnd)}
            detail="Theo nhóm đơn trong kỳ"
            icon="document"
            tone="teal"
            to="/crm/orders/stock-sales"
          />
          <VisualMetric
            label="Đã giao"
            value={format(report.sales.delivered)}
            detail="Đơn đã hoàn thành giao"
            icon="check"
            tone="violet"
            to="/crm/orders/stock-sales"
          />
        </>
      )}
      {stockOnly && (
        <>
          <VisualMetric
            label="Mã hàng tồn kho"
            value={format(report.stock.length)}
            detail="Mã hàng trong báo cáo"
            icon="box"
            tone="blue"
            to="/crm/products/stock"
          />
          <VisualMetric
            label="Lô chờ xử lý"
            value={format(report.held.length)}
            detail="Chưa được giải phóng"
            icon="clock"
            tone="violet"
            to="/crm/products/batches"
          />
          <VisualMetric
            label="Đang chuyển kho"
            value={format(report.inTransit)}
            detail="Phiếu đã xuất kho"
            icon="box"
            tone="teal"
            to="/crm/warehouses/transfers"
          />
        </>
      )}
      <VisualMetric
        label="Mã cần bổ sung"
        value={format(shortage)}
        detail="Bằng hoặc dưới ngưỡng đặt lại"
        icon="warning"
        tone="amber"
        to="/crm/analytics/stock-health"
      />
    </div>
  );
}

function metricValue(day: CommerceTrendDay, metric: Metric) {
  if (metric === "orders") return day.orders;
  if (metric === "reconciled") return day.reconciledVnd;
  return day.reconciledVnd - day.refundedVnd;
}

function SalesTrend({ daily }: { daily?: CommerceTrendDay[] }) {
  const [metric, setMetric] = useState<Metric>("orders");
  const [selected, setSelected] = useState<number | null>(null);
  const id = useId();
  const rows = daily ?? [];
  const activeIndex = Math.min(selected ?? rows.length - 1, rows.length - 1);
  const values = rows.map((row) => metricValue(row, metric));
  const maximum = Math.ceil(Math.max(4, ...values) / 4) * 4;
  const W = 660,
    H = 244,
    left = 52,
    top = 18,
    right = W - 18,
    bottom = H - 35;
  const x = (index: number) =>
    rows.length === 1
      ? (left + right) / 2
      : left + (index / Math.max(1, rows.length - 1)) * (right - left);
  const y = (value: number) => bottom - (value / maximum) * (bottom - top);
  const line = values
    .map((value, index) => `${index === 0 ? "M" : "L"}${x(index)},${y(value)}`)
    .join(" ");
  const area = values.length
    ? `${line} L${x(values.length - 1)},${bottom} L${x(0)},${bottom} Z`
    : "";
  const metricFormat = metric === "orders" ? format : money;
  const total = values.reduce((sum, value) => sum + value, 0);
  function choose(index: number) {
    setSelected(Math.max(0, Math.min(rows.length - 1, index)));
  }
  return (
    <Panel
      title="Xu hướng đơn từ kho"
      detail="Theo ngày tạo đơn · Giờ Việt Nam"
      className="commerceVizTrend"
      action={
        <div
          className="commerceVizSegments"
          role="group"
          aria-label="Chỉ số xu hướng"
        >
          {(Object.keys(metricLabels) as Metric[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={metric === value}
              onClick={() => setMetric(value)}
            >
              {metricLabels[value]}
            </button>
          ))}
        </div>
      }
    >
      {rows.length ? (
        <>
          <div className="commerceVizTrendSummary">
            <strong>{metricFormat(total)}</strong>
            <span>{metricLabels[metric]} trong kỳ</span>
          </div>
          <div
            tabIndex={0}
            role="group"
            aria-label="Biểu đồ xu hướng. Sử dụng phím trái và phải để chọn ngày."
            className="commerceVizPlot"
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                choose(activeIndex + (event.key === "ArrowLeft" ? -1 : 1));
              }
            }}
          >
            <svg
              viewBox={`0 0 ${W} ${H}`}
              role="img"
              aria-label={`${metricLabels[metric]}, ${rows.length} ngày`}
            >
              <defs>
                <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3158ee" stopOpacity=".22" />
                  <stop offset="100%" stopColor="#3158ee" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
                <g key={fraction}>
                  <line
                    className="commerceVizGridLine"
                    x1={left}
                    x2={right}
                    y1={y(maximum * fraction)}
                    y2={y(maximum * fraction)}
                  />
                  <text
                    className="commerceVizAxis"
                    x={left - 10}
                    y={y(maximum * fraction) + 4}
                    textAnchor="end"
                  >
                    {compactNumber.format(maximum * fraction)}
                  </text>
                </g>
              ))}
              <g key={metric} className="commerceVizPlotReveal">
                <path
                  className="commerceVizDataArea"
                  d={area}
                  fill={`url(#${id}-fill)`}
                />
                <path
                  className="commerceVizDataLine"
                  pathLength={1}
                  d={line}
                  fill="none"
                  stroke="#2854de"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
                {rows.length === 1 && (
                  <circle cx={x(0)} cy={y(values[0])} r="4" fill="#2854de" />
                )}
              </g>
              {rows
                .filter(
                  (_, index) =>
                    index === 0 ||
                    index === rows.length - 1 ||
                    index === Math.floor((rows.length - 1) / 2),
                )
                .map((row) => (
                  <text
                    className="commerceVizAxis"
                    key={row.day}
                    x={x(rows.indexOf(row))}
                    y={H - 10}
                    textAnchor="middle"
                  >
                    {row.day.slice(8)}/{row.day.slice(5, 7)}
                  </text>
                ))}
              {activeIndex >= 0 && (
                <g aria-hidden="true">
                  <line
                    x1={x(activeIndex)}
                    x2={x(activeIndex)}
                    y1={top}
                    y2={bottom}
                    stroke="#a9b9e5"
                    strokeDasharray="4 4"
                  />
                  <circle
                    cx={x(activeIndex)}
                    cy={y(values[activeIndex])}
                    r="5"
                    fill="#2854de"
                    stroke="white"
                    strokeWidth="2"
                  />
                </g>
              )}
              {rows.map((row, index) => {
                const start =
                  index === 0 ? left : (x(index - 1) + x(index)) / 2;
                const end =
                  index === rows.length - 1
                    ? right
                    : (x(index) + x(index + 1)) / 2;
                return (
                  <rect
                    key={row.day}
                    x={start}
                    y={top}
                    width={end - start}
                    height={bottom - top}
                    fill="transparent"
                    onPointerEnter={() => choose(index)}
                    onPointerDown={() => choose(index)}
                  />
                );
              })}
            </svg>
          </div>
          <div className="commerceVizPoint">
            <button
              type="button"
              aria-label="Ngày trước"
              disabled={activeIndex <= 0}
              onClick={() => choose(activeIndex - 1)}
            >
              ‹
            </button>
            <output aria-live="polite">
              <span>
                {rows[activeIndex].day.slice(8)}/
                {rows[activeIndex].day.slice(5, 7)}/
                {rows[activeIndex].day.slice(0, 4)}
              </span>
              <strong>{metricFormat(values[activeIndex])}</strong>
            </output>
            <button
              type="button"
              aria-label="Ngày sau"
              disabled={activeIndex >= rows.length - 1}
              onClick={() => choose(activeIndex + 1)}
            >
              ›
            </button>
          </div>
          {total === 0 && (
            <p className="commerceVizEmptyNote">
              Chưa phát sinh {metric === "orders" ? "đơn" : "số tiền"} trong kỳ.
            </p>
          )}
          <details className="commerceVizDetails">
            <summary>Xem số liệu từng ngày</summary>
            <div className="commerceTableScroll">
              <table>
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Số đơn</th>
                    <th>Đã đối soát</th>
                    <th>Thu ròng</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.day}>
                      <td>{row.day}</td>
                      <td>{format(row.orders)}</td>
                      <td>{money(row.reconciledVnd)}</td>
                      <td>{money(row.reconciledVnd - row.refundedVnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <div className="commerceVizEmpty">
          <CrmIcon name="clock" />
          <p>Chưa có chuỗi dữ liệu theo ngày.</p>
        </div>
      )}
    </Panel>
  );
}

function DonutPanel({
  title,
  detail,
  segments,
  unit,
  action,
  available = true,
}: {
  title: string;
  detail: string;
  segments: Segment[];
  available?: boolean;
  unit: string;
  action?: ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  const active = segments.find((segment) => segment.label === selected);
  let cursor = 0;
  const gradient = segments
    .filter((segment) => segment.value > 0)
    .map((segment) => {
      const from = cursor;
      cursor += (segment.value / total) * 100;
      return `${segment.color} ${from}% ${cursor}%`;
    })
    .join(",");
  return (
    <Panel
      title={title}
      detail={detail}
      action={action}
      className="commerceVizDonutPanel"
    >
      <div className="commerceVizDonutLayout">
        <div
          className="commerceVizDonut"
          style={
            {
              "--ring": total ? `conic-gradient(${gradient})` : "#e7ecf4",
            } as CSSProperties
          }
          role="img"
          aria-label={
            available
              ? `${title}, ${format(total)} ${unit}`
              : `${title}, chưa có số liệu`
          }
        >
          <div>
            <strong>{available ? format(active?.value ?? total) : "—"}</strong>
            <span>
              {available ? (active ? active.label : unit) : "Chưa có số liệu"}
            </span>
            {active && total > 0 && (
              <small>{Math.round((active.value / total) * 100)}%</small>
            )}
          </div>
        </div>
        <div className="commerceVizLegend">
          {segments.map((segment) => (
            <button
              key={segment.label}
              type="button"
              aria-pressed={selected === segment.label}
              onClick={() =>
                setSelected((current) =>
                  current === segment.label ? null : segment.label,
                )
              }
            >
              <i style={{ background: segment.color }} />
              <span>{segment.label}</span>
              <strong>{format(segment.value)}</strong>
            </button>
          ))}
        </div>
      </div>
      {total === 0 && (
        <p className="commerceVizEmptyNote">
          {available
            ? "Chưa có dữ liệu trong phạm vi báo cáo."
            : "Chưa nhận được số liệu trạng thái đơn."}
        </p>
      )}
    </Panel>
  );
}

function StockHealth({ stock }: { stock: StockRow[] }) {
  const out = stock.filter((row) => row.available <= 0).length;
  const low = stock.filter(
    (row) => row.available > 0 && row.available <= row.reorderLevel,
  ).length;
  return (
    <DonutPanel
      title="Sức khỏe tồn kho"
      detail="Số mã hàng theo lượng tồn khả dụng"
      unit="mã hàng"
      segments={[
        { label: "Đủ tồn", value: stock.length - out - low, color: "#0e9482" },
        { label: "Cần bổ sung", value: low, color: "#d98b29" },
        { label: "Hết khả dụng", value: out, color: "#d95a68" },
      ]}
    />
  );
}

function SalesChannels({ report }: { report: Report }) {
  const labels: Record<string, string> = {
    retail: "Bán lẻ",
    wholesale: "Bán sỉ",
    studio: "Studio",
  };
  return (
    <DonutPanel
      title="Kênh bán hàng"
      detail="Phân bố số đơn theo kênh"
      unit="đơn"
      segments={report.sales.channels.map((channel, index) => ({
        label: labels[channel.channel] ?? channel.channel,
        value: channel.orders,
        color: colors[index % colors.length],
      }))}
    />
  );
}

function Fulfillment({ report }: { report: Report }) {
  const labels: Record<string, string> = {
    reserved: "Đã giữ hàng",
    picked: "Đã lấy hàng",
    packed: "Đã đóng gói",
    dispatched: "Đã xuất kho",
    delivered: "Đã giao",
    cancelled: "Đã hủy",
  };
  const segments = (report.sales.statuses ?? []).map((item, index) => ({
    label: labels[item.status] ?? item.status,
    value: item.orders,
    color: colors[index % colors.length],
  }));
  return (
    <DonutPanel
      title="Tiến độ giao hàng"
      detail="Trạng thái hiện tại của đơn trong kỳ"
      unit="đơn"
      segments={segments}
      available={report.sales.statuses !== undefined}
    />
  );
}

function OrderHours({ report }: { report: Report }) {
  const [selected, setSelected] = useState<number | null>(null);
  const rows = report.sales.hours;
  const max = Math.max(1, ...rows.map((row) => row.orders));
  const active = rows.find((row) => row.start === selected);
  return (
    <Panel
      title="Khung giờ tạo đơn"
      detail="Số đơn theo khung 4 giờ · Giờ Việt Nam"
    >
      <div
        className="commerceVizHours"
        role="group"
        aria-label="Số đơn theo khung giờ"
      >
        {rows.map((row, index) => (
          <button
            type="button"
            key={row.start}
            aria-pressed={selected === row.start}
            aria-label={`${row.start}:00 đến ${row.start + 3}:59, ${format(row.orders)} đơn`}
            onClick={() => setSelected(row.start)}
          >
            <strong>{format(row.orders)}</strong>
            <span className="commerceVizHourTrack">
              <i
                style={
                  {
                    "--bar-size": `${(row.orders / max) * 100}%`,
                    "--bar-delay": `${index * 35}ms`,
                  } as CSSProperties
                }
              />
            </span>
            <small>{String(row.start).padStart(2, "0")}h</small>
          </button>
        ))}
      </div>
      <p className="commerceVizEmptyNote" aria-live="polite">
        {active
          ? `${active.start}:00–${active.start + 3}:59 · ${format(active.orders)} đơn`
          : report.sales.orders
            ? "Chọn cột để xem khung giờ."
            : "Chưa phát sinh đơn trong kỳ."}
      </p>
    </Panel>
  );
}

function StockAvailability({ report }: { report: Report }) {
  const rows = [...report.stock]
    .sort(
      (a, b) =>
        Number(a.available > a.reorderLevel) -
          Number(b.available > b.reorderLevel) ||
        a.name.localeCompare(b.name, "vi"),
    )
    .slice(0, 5);
  return (
    <Panel
      title="Tồn khả dụng theo mã"
      detail="Ưu tiên mã cần bổ sung · đơn vị riêng từng SKU"
      action={
        <Link className="commerceVizLink" to="/crm/analytics/stock-health">
          Xem tất cả ↗
        </Link>
      }
    >
      {rows.length ? (
        <div className="commerceVizStockRows">
          {rows.map((row, index) => (
            <div key={row.id} className="commerceVizStockRow">
              <div>
                <Link
                  to={`/crm/products/stock?record=${encodeURIComponent(row.id)}`}
                >
                  {row.name}
                </Link>
                <span>
                  {format(row.available)} / {format(row.onHand)} {row.unit}
                </span>
              </div>
              <div
                className="commerceVizStockTrack"
                role="img"
                aria-label={`${format(row.available)} khả dụng trên ${format(row.onHand)} ${row.unit}`}
              >
                <i
                  className={
                    row.available <= row.reorderLevel ? "stock-low" : ""
                  }
                  style={
                    {
                      "--bar-size": `${row.onHand > 0 ? Math.min(100, (row.available / row.onHand) * 100) : 0}%`,
                      "--bar-delay": `${index * 45}ms`,
                    } as CSSProperties
                  }
                />
              </div>
              <small>
                {row.quarantined > 0
                  ? `${format(row.quarantined)} ${row.unit} cách ly`
                  : row.available <= row.reorderLevel
                    ? "Cần bổ sung"
                    : "Đủ tồn"}
              </small>
            </div>
          ))}
        </div>
      ) : (
        <div className="commerceVizEmpty">
          <CrmIcon name="box" />
          <p>Chưa có mã hàng và số dư vật lý.</p>
        </div>
      )}
    </Panel>
  );
}

function WarehouseAlerts({ report }: { report: Report }) {
  const rows = [
    {
      label: "Lô chờ xử lý",
      value: report.held.length,
      to: "/crm/products/batches",
      icon: "clock" as const,
      tone: "amber",
    },
    {
      label: "Lô hết hạn",
      value: report.expired.length,
      to: "/crm/products/batches",
      icon: "warning" as const,
      tone: "rose",
    },
    {
      label: "Lô sắp hết hạn",
      value: report.expiring.length,
      to: "/crm/dashboard/alerts",
      icon: "clock" as const,
      tone: "violet",
    },
    {
      label: "Đang chuyển kho",
      value: report.inTransit,
      to: "/crm/warehouses/transfers",
      icon: "box" as const,
      tone: "blue",
    },
  ];
  return (
    <Panel
      title="Việc kho cần theo dõi"
      detail="Trạng thái hiện tại"
      action={
        <Link className="commerceVizLink" to="/crm/dashboard/alerts">
          Cảnh báo ↗
        </Link>
      }
    >
      <div className="commerceVizActions">
        {rows.map((row) => (
          <Link key={row.label} to={row.to}>
            <span className={`commerceVizActionIcon tone-${row.tone}`}>
              <CrmIcon name={row.icon} />
            </span>
            <span>{row.label}</span>
            <strong>
              {row.label === "Lô sắp hết hạn" && report.expiryAlertDays === null
                ? "—"
                : format(row.value)}
            </strong>
            <span aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </Panel>
  );
}

function CountAccuracy({ report }: { report: Report }) {
  const value = report.countAccuracy;
  const percent = value === null ? null : Math.round(value * 1000) / 10;
  return (
    <Panel
      title="Độ khớp kiểm kê"
      detail="Tỉ lệ dòng đã kiểm kê có tồn thực khớp kỳ vọng"
    >
      <div className="commerceVizAccuracy">
        <div
          className="commerceVizRing"
          style={{ "--accuracy": `${percent ?? 0}%` } as CSSProperties}
        >
          <strong>{percent === null ? "—" : `${format(percent)}%`}</strong>
          <span>{percent === null ? "Chưa có dữ liệu" : "Độ khớp"}</span>
        </div>
        <p>
          {percent === null
            ? "Hoàn tất phiếu kiểm kê để đo độ khớp."
            : "Tính từ những dòng trong phiếu đã hoàn tất."}
        </p>
        <Link className="commerceVizLink" to="/crm/warehouses/counts">
          Mở phiếu kiểm kê ↗
        </Link>
      </div>
    </Panel>
  );
}

export function CommerceCharts({
  report,
  mode,
}: {
  report: Report;
  mode: "overview" | "sales" | "stock" | "alerts";
}) {
  if (mode === "overview")
    return (
      <div className="commerceVizGrid">
        <SalesTrend daily={report.sales.daily} />
        <StockHealth stock={report.stock} />
        <SalesChannels report={report} />
        <StockAvailability report={report} />
        <WarehouseAlerts report={report} />
        <CountAccuracy report={report} />
      </div>
    );
  if (mode === "sales")
    return (
      <div className="commerceVizGrid">
        <SalesTrend daily={report.sales.daily} />
        <SalesChannels report={report} />
        <Fulfillment report={report} />
        <OrderHours report={report} />
      </div>
    );
  return (
    <div className="commerceVizGrid commerceVizStockGrid">
      <StockHealth stock={report.stock} />
      <StockAvailability report={report} />
      {mode === "stock" ? (
        <CountAccuracy report={report} />
      ) : (
        <WarehouseAlerts report={report} />
      )}
    </div>
  );
}

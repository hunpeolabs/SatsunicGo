import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Link,
  NavLink,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import type { User } from "firebase/auth";
import { AccountProfile } from "../../app/SiteChrome";
import { LoadingState } from "../../shared/Loading";
import { callService } from "../../shared/firebase";
import { commerceLegacyTarget } from "../../../packages/domain/commerce-routes";
import {
  commerceReadRoles,
  commerceWriteRoles,
  type CommerceKind,
} from "../../../packages/domain/commerce";
import { Records, recordSpecs, type RecordPage } from "./records";
import { Catalog } from "./Catalog";
import { OrdersOverview } from "./OrdersOverview";
import { Notifications } from "../notifications/Notifications";
import { NotificationPreferences } from "../notifications/NotificationPreferences";
import type { CustomerRow } from "../../../packages/domain/crm";
import type { Order } from "../../../packages/domain";
import { CommerceReport, HelpCenter, OrderBoard } from "./Reports";
import "./integrated-workspace.css";
import "./integrated-workbench.css";
import "./commerce-admin.css";
const Dashboard = lazy(() =>
  import("./Dashboard").then((m) => ({ default: m.Dashboard })),
);
const Activity = lazy(() =>
  import("./Activity").then((m) => ({ default: m.Activity })),
);
const Workshop = lazy(() =>
  import("../operations/Workbench").then((m) => ({ default: m.Workbench })),
);
const Customers = lazy(() =>
  import("./Customers").then((m) => ({ default: m.Customers })),
);
const Customer = lazy(() =>
  import("./Customer").then((m) => ({ default: m.Customer })),
);
const Returns = lazy(() =>
  import("../operations/Returns").then((m) => ({ default: m.Returns })),
);
const Shipping = lazy(() =>
  import("../shipping/Shipping").then((m) => ({ default: m.Shipping })),
);
const Refunds = lazy(() =>
  import("../payments/Refunds").then((m) => ({ default: m.Refunds })),
);
const Finance = lazy(() =>
  import("../payments/Finance").then((m) => ({ default: m.Finance })),
);
const Documents = lazy(() =>
  import("../invoices/Documents").then((m) => ({ default: m.Documents })),
);
const StaffSupport = lazy(() =>
  import("../support/Thread").then((m) => ({ default: m.StaffSupport })),
);
const Settings = lazy(() =>
  import("../settings/Settings").then((m) => ({ default: m.Settings })),
);
const StaffAccess = lazy(() =>
  import("../settings/StaffAccess").then((m) => ({ default: m.StaffAccess })),
);
const PlanEditor = lazy(() =>
  import("../membership/PlanEditor").then((m) => ({ default: m.PlanEditor })),
);
const ChangeQueue = lazy(() =>
  import("../orders/Changes").then((m) => ({ default: m.ChangeQueue })),
);
const ShippingRates = lazy(() =>
  import("../shipping/ShippingRates").then((m) => ({
    default: m.ShippingRates,
  })),
);
const Studio = lazy(() =>
  import("../content/studio/Studio").then((m) => ({ default: m.Studio })),
);
const Content = lazy(() =>
  import("../content/ContentEditor").then((m) => ({
    default: m.ContentEditor,
  })),
);
const Campaigns = lazy(() =>
  import("../content/Campaigns").then((m) => ({ default: m.Campaigns })),
);
const manage = ["OWNER", "OPERATIONS_MANAGER"],
  staff = [
    ...manage,
    "BUYER",
    "WAREHOUSE",
    "FINANCE",
    "SUPPORT",
    "CONTENT_EDITOR",
  ],
  operations = staff.filter((role) => role !== "CONTENT_EDITOR"),
  warehouse = [...manage, "WAREHOUSE"],
  finance = ["OWNER", "FINANCE"],
  care = [...manage, "SUPPORT"],
  content = ["OWNER", "CONTENT_EDITOR"];
const page = (
  path: string,
  label: string,
  roles: readonly string[],
  kind?: CommerceKind,
) => ({ path, label, roles, kind });
const inventoryPage = (path: string, label: string, kind: CommerceKind) =>
  page(path, label, commerceReadRoles[kind], kind);
const modules = [
  {
    id: "dashboard",
    label: "Bảng điều khiển",
    icon: "dashboard",
    pages: [
      page("overview", "Tổng quan", manage),
      page("activity", "Hoạt động", manage),
      page("alerts", "Cảnh báo", manage),
    ],
  },
  {
    id: "products",
    label: "Sản phẩm",
    icon: "products",
    pages: [
      page("catalog", "Danh mục", staff),
      page("editor", "Biên tập sản phẩm", content),
      inventoryPage("batches", "Lô hàng", "lots"),
      inventoryPage("stock", "Mã hàng tồn", "skus"),
      inventoryPage("recipes", "Công thức", "recipes"),
      page("campaigns", "Chiến dịch", content),
      page("studio", "Blog Studio", content),
    ],
  },
  {
    id: "orders",
    label: "Đơn hàng",
    icon: "orders",
    pages: [
      page("all", "Tất cả đơn", operations),
      page("board", "Bảng xử lý", operations),
      page("returns", "Hàng trả mua hộ", warehouse),
      inventoryPage("stock-sales", "Đơn bán từ kho", "sales"),
      inventoryPage("stock-returns", "Hàng trả từ kho", "returns"),
      page("changes", "Thay đổi chờ áp dụng", manage),
    ],
  },
  {
    id: "purchasing",
    label: "Mua hàng",
    icon: "purchasing",
    pages: [
      inventoryPage("purchase-orders", "Đơn mua", "purchaseOrders"),
      inventoryPage("suppliers", "Nhà cung cấp", "suppliers"),
      inventoryPage("materials", "Vật tư", "materials"),
      page("sourcing", "Mua hộ khách hàng", [...manage, "BUYER"]),
    ],
  },
  {
    id: "warehouses",
    label: "Kho hàng",
    icon: "warehouses",
    pages: [
      inventoryPage("locations", "Vị trí", "locations"),
      inventoryPage("transfers", "Điều chuyển", "transfers"),
      inventoryPage("counts", "Kiểm kê", "counts"),
      inventoryPage("inventory", "Tồn theo vị trí", "balances"),
      inventoryPage("movements", "Biến động", "movements"),
      page("receiving", "Nhận và đóng gói", warehouse),
      page("shipping", "Kiện và vận chuyển", warehouse),
    ],
  },
  {
    id: "analytics",
    label: "Phân tích",
    icon: "analytics",
    pages: [
      page("overview", "Tổng quan", manage),
      page("sales", "Doanh số", manage),
      page("stock-health", "Sức khỏe tồn kho", manage),
    ],
  },
  {
    id: "customers",
    label: "Khách hàng",
    icon: "customers",
    pages: [
      page("stockists", "Doanh nghiệp", care),
      page("shoppers", "Khách cá nhân", care),
      page("registered", "Tài khoản", care),
      inventoryPage("contacts", "Liên hệ", "contacts"),
      page("follow-ups", "Chăm sóc", care),
    ],
  },
  {
    id: "settings",
    label: "Cài đặt",
    icon: "settings",
    pages: [
      page("account", "Tài khoản", staff),
      page("company", "Doanh nghiệp", ["OWNER"]),
      page("team", "Nhân viên", ["OWNER"]),
      page("billing", "Thanh toán", finance),
      page("notifications", "Thông báo", staff),
      page("documents", "Hóa đơn", ["OWNER", "FINANCE", "SUPPORT"]),
      page("refunds", "Hoàn tiền", finance),
      page("membership", "Thành viên", ["OWNER"]),
      page("shipping-rates", "Biểu phí", ["OWNER"]),
      inventoryPage("stock-settings", "Thông số kho", "settings"),
    ],
  },
  {
    id: "help",
    label: "Trợ giúp",
    icon: "help",
    pages: [
      page("center", "Trung tâm trợ giúp", staff),
      page("tickets", "Hội thoại", care),
    ],
  },
];
const paths: Record<string, ReactNode> = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  products: <path d="m3 7 9-4 9 4v10l-9 4-9-4ZM3 7l9 4 9-4m-9 4v10" />,
  orders: <path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h6" />,
  purchasing: (
    <>
      <path d="M3 4h2l3 12h11l2-9H6" />
      <circle cx="9" cy="20" r="1" />
      <circle cx="18" cy="20" r="1" />
    </>
  ),
  warehouses: <path d="M3 10 12 3l9 7v11H3Zm5 11v-8h8v8M9 16h6" />,
  analytics: <path d="M3 3v18h18M7 17v-5m5 5V8m5 9v-9" />,
  customers: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 21v-4a6 6 0 0 1 12 0v4m1-16a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01" />
    </>
  ),
};
function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
function Search({ roles, close }: { roles: string[]; close: () => void }) {
  const [query, setQuery] = useState(""),
    [submitted, setSubmitted] = useState(""),
    [results, setResults] = useState<{ name: string; url: string }[]>([]),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  const pages = modules.flatMap((module) =>
    module.pages
      .filter((page) => page.roles.some((role) => roles.includes(role)))
      .map((page) => ({
        name: `${module.label} / ${page.label}`,
        url: `/crm/${module.id}/${page.path}`,
        kind: page.kind,
      })),
  );
  const filtered = pages.filter((page) =>
    page.name
      .toLocaleLowerCase("vi")
      .includes(query.trim().toLocaleLowerCase("vi")),
  );
  async function search() {
    if (!query.trim()) return;
    setPending(true);
    setError("");
    setResults([]);
    setSubmitted(query);
    const allowed = pages
      .filter((page) => page.kind)
      .filter(
        (page, index, all) =>
          all.findIndex((other) => other.kind === page.kind) === index,
      );
    const term = query.trim(),
      isId = /^[A-Za-z0-9_-]{12,320}$/.test(term);
    const requests: Promise<{ name: string; url: string }[]>[] = allowed.map(
      async (page) => {
        const data = await callService<RecordPage>(
          "listCommerceRecords",
          { kind: page.kind, ...(isId ? { id: term } : { search: term }) },
          "inline",
        );
        return data.rows.map((row) => ({
          name: row.name,
          url: `${page.url}?record=${encodeURIComponent(row.id)}`,
        }));
      },
    );
    if (care.some((role) => roles.includes(role)))
      requests.push(
        callService<{ rows: CustomerRow[] }>(
          "listCustomers",
          { search: term, mode: isId ? "id" : "name" },
          "inline",
        ).then((result) =>
          result.rows.map((row) => ({
            name: row.displayName || row.businessName || row.id,
            url: `/crm/customers/shoppers/${encodeURIComponent(row.id)}`,
          })),
        ),
      );
    if (
      isId &&
      term.length <= 80 &&
      operations.some((role) => roles.includes(role))
    )
      requests.push(
        callService<{ rows: Order[] }>(
          "listWork",
          { kind: "orders", id: term },
          "inline",
        ).then((result) =>
          result.rows.map((row) => ({
            name: row.items?.[0]?.name || row.id,
            url: `/crm/orders/all?order=${encodeURIComponent(row.id)}`,
          })),
        ),
      );
    if (isId && term.length <= 80 && care.some((role) => roles.includes(role)))
      requests.push(
        callService<{ rows: { id: string; subject?: string }[] }>(
          "listWork",
          { kind: "supportTickets", id: term },
          "inline",
        ).then((result) =>
          result.rows.map((row) => ({
            name: row.subject || row.id,
            url: `/crm/help/tickets?ticket=${encodeURIComponent(row.id)}`,
          })),
        ),
      );
    const found = await Promise.allSettled(requests);
    setResults(
      found.flatMap((result) =>
        result.status === "fulfilled" ? result.value : [],
      ),
    );
    if (found.some((result) => result.status === "rejected"))
      setError("Một số nguồn chưa tìm được.");
    setPending(false);
  }
  return (
    <>
      <h2>Tìm công việc và hồ sơ</h2>
      <form
        className="commerceFilter"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <input
          autoFocus
          aria-label="Tìm kiếm"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Tên hoặc mã hồ sơ…"
        />
        <button className="commercePrimary" type="submit" disabled={pending}>
          {pending ? "Đang tìm…" : "Tìm hồ sơ"}
        </button>
      </form>
      <h3>Trang</h3>
      <ul className="commerceSearchList">
        {filtered.map((page) => (
          <li key={page.url}>
            <Link to={page.url} onClick={close}>
              {page.name}
            </Link>
          </li>
        ))}
      </ul>
      {submitted && (
        <>
          <h3>Hồ sơ phù hợp</h3>
          {error && <p role="alert">{error}</p>}
          {results.length ? (
            <ul className="commerceSearchList">
              {results.map((result) => (
                <li key={result.url}>
                  <Link to={result.url} onClick={close}>
                    {result.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            !pending && <p>Không có hồ sơ phù hợp trong kết quả đã đọc.</p>
          )}
        </>
      )}
    </>
  );
}
export function CommerceWorkspace({
  roles,
  uid,
  user,
  name,
  signOut,
  busy,
}: {
  roles: string[];
  uid: string;
  user: User;
  name: string;
  signOut: () => void;
  busy: boolean;
}) {
  const location = useLocation(),
    navigate = useNavigate(),
    [popup, setPopup] = useState<"menu" | "search" | "create" | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const permitted = modules
    .map((module) => ({
      ...module,
      pages: module.pages.filter((page) =>
        page.roles.some((role) => roles.includes(role)),
      ),
    }))
    .filter((module) => module.pages.length);
  const parts = location.pathname.replace(/^\/crm\/?/, "").split("/");
  const [moduleId, pageId, detailId] = parts;
  const module = permitted.find((item) => item.id === moduleId),
    current = module?.pages.find((page) => page.path === pageId);
  const defaultModule =
    permitted.find((group) => group.id === "dashboard") ??
    permitted.find(
      (group) =>
        group.id ===
        (roles.includes("FINANCE")
          ? "settings"
          : roles.includes("WAREHOUSE")
            ? "warehouses"
            : roles.includes("BUYER")
              ? "purchasing"
              : roles.includes("SUPPORT")
                ? "help"
                : "products"),
    ) ??
    permitted[0];
  const defaultPage =
    defaultModule?.pages.find((page) =>
      [
        "overview",
        "billing",
        "receiving",
        "sourcing",
        "tickets",
        "catalog",
      ].includes(page.path),
    ) ?? defaultModule?.pages[0];
  useEffect(() => {
    if (popup) dialog.current?.showModal();
    else dialog.current?.close();
  }, [popup]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPopup("search");
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const legacy = commerceLegacyTarget(
    location.pathname,
    location.search,
    location.hash,
  );
  if (legacy) return <Navigate to={legacy} replace />;
  if (!moduleId && defaultModule)
    return (
      <Navigate to={`/crm/${defaultModule.id}/${defaultPage?.path}`} replace />
    );
  if (module && !pageId)
    return (
      <Navigate
        to={`/crm/${module.id}/${module.pages[0].path}${location.search}${location.hash}`}
        replace
      />
    );
  if (moduleId === "studio" && roles.some((role) => content.includes(role)))
    return (
      <Suspense
        fallback={<LoadingState variant="panel">Đang mở Studio…</LoadingState>}
      >
        <Studio uid={uid} roles={roles} name={name} />
      </Suspense>
    );
  if (moduleId === "products" && pageId === "studio" && current)
    return <Navigate to="/crm/studio" replace />;
  function screen() {
    if (!module || !current)
      return (
        <section className="commerceCard">
          <h1>Không thể mở công việc</h1>
          <p>Kiểm tra quyền hiện hành hoặc chọn mục trong menu.</p>
          <Link to="/crm">Về trang tổng quan</Link>
        </section>
      );
    const path = `${module.id}/${current.path}`;
    if (current.kind && recordSpecs[current.kind])
      return (
        <Records spec={recordSpecs[current.kind]!} roles={roles} key={path} />
      );
    switch (path) {
      case "dashboard/overview": {
        const query = new URLSearchParams(location.search);
        if (query.has("tab") || query.has("from") || query.has("until"))
          return (
            <>
              <div className="commerceDashboardViews">
                <Link to="/crm/dashboard/overview">← Tổng quan thương mại</Link>
                <span aria-current="page">Website & mua hộ</span>
              </div>
              <Dashboard />
            </>
          );
        return <CommerceReport mode="overview" dashboard />;
      }
      case "dashboard/activity":
        return <Activity />;
      case "dashboard/alerts":
        return <CommerceReport mode="alerts" />;
      case "products/catalog":
        return (
          <Catalog
            canEdit={roles.some((role) => content.includes(role))}
            canManageStock={roles.some((role) => manage.includes(role))}
            canReadStock={roles.some((role) =>
              commerceReadRoles.skus.includes(role),
            )}
          />
        );
      case "products/editor":
        return <Content />;
      case "products/campaigns":
        return <Campaigns />;
      case "orders/all": {
        const query = new URLSearchParams(location.search);
        return query.get("order") ||
          query.get("queue") ||
          query.get("view") === "workbench" ? (
          <Workshop roles={roles} />
        ) : (
          <OrdersOverview roles={roles} />
        );
      }
      case "orders/board":
        return <OrderBoard />;
      case "orders/returns":
        return <Returns roles={roles} />;
      case "orders/changes":
        return <ChangeQueue />;
      case "purchasing/sourcing":
        return <Workshop roles={roles} queue="purchasing" />;
      case "warehouses/receiving":
        return <Workshop roles={roles} queue="warehouse" />;
      case "warehouses/shipping":
        return <Shipping roles={roles} />;
      case "analytics/overview":
        return (
          <>
            <CommerceReport mode="overview" />
            <div className="commerceCard">
              <h2>Hoạt động mua hộ</h2>
              <Link to="/crm/dashboard/overview?tab=customers">
                Xem doanh số và báo cáo mua hộ
              </Link>
            </div>
          </>
        );
      case "analytics/sales":
        return <CommerceReport mode="sales" />;
      case "analytics/stock-health":
        return <CommerceReport mode="stock" />;
      case "customers/stockists":
        return (
          <>
            <div className="commerceSectionSwitch">
              <Link to="/crm/customers/contacts?relation=segment&value=business">
                Liên hệ doanh nghiệp do nhân viên quản lý
              </Link>
            </div>
            <Customers segment="business" key="business" />
          </>
        );
      case "customers/shoppers":
        return detailId ? (
          <Customer customerId={detailId} key={detailId} />
        ) : (
          <>
            <div className="commerceSectionSwitch">
              <Link to="/crm/customers/contacts?relation=segment&value=shopper">
                Liên hệ cá nhân do nhân viên quản lý
              </Link>
            </div>
            <Customers segment="shopper" key="shopper" />
          </>
        );
      case "customers/registered":
        return <Customers key="registered" />;
      case "customers/follow-ups":
        return <Customers followUps uid={uid} />;
      case "settings/account":
        return (
          <section className="commerceCard">
            <h1>Tài khoản</h1>
            <p>{name}</p>
            <p>{user.email}</p>
            <Link to="/account/security">Bảo mật và xác thực hai lớp</Link>
            <p>
              <button type="button" onClick={signOut} disabled={busy}>
                Đăng xuất
              </button>
            </p>
          </section>
        );
      case "settings/company":
        return <Settings />;
      case "settings/team":
        return <StaffAccess />;
      case "settings/billing":
        return <Finance />;
      case "settings/documents":
        return <Documents staff />;
      case "settings/refunds":
        return <Refunds />;
      case "settings/membership":
        return <PlanEditor />;
      case "settings/shipping-rates":
        return <ShippingRates staff />;
      case "settings/notifications":
        return (
          <>
            {manage.some((role) => roles.includes(role)) ? (
              <Activity />
            ) : (
              <h1>Thông báo</h1>
            )}
            <Notifications uid={uid} expanded />
            <NotificationPreferences user={user} />
          </>
        );
      case "help/center":
        return <HelpCenter />;
      case "help/tickets":
        return <StaffSupport />;
      default:
        return <p>Không tìm thấy công việc.</p>;
    }
  }
  const closable = () => setPopup(null);
  const nav = (
    <nav aria-label="Các mô-đun vận hành">
      {permitted.map((group) => (
        <NavLink
          key={group.id}
          to={`/crm/${group.id}/${group.pages[0].path}`}
          className={group.id === moduleId ? "commerceNavActive" : undefined}
          onClick={closable}
        >
          <Icon name={group.icon} />
          <span>{group.label}</span>
        </NavLink>
      ))}
    </nav>
  );
  const createPages = permitted.flatMap((group) =>
    group.pages
      .filter(
        (page) =>
          page.kind &&
          recordSpecs[page.kind]?.create &&
          (
            recordSpecs[page.kind]!.create!.roles ??
            commerceWriteRoles[page.kind]
          ).some((role) => roles.includes(role)),
      )
      .map((page) => ({
        path: `/crm/${group.id}/${page.path}?new=1`,
        label: recordSpecs[page.kind!]!.create!.label,
      })),
  );
  return (
    <section className="commerceShell workspaceShell">
      <aside className="commerceSidebar">
        <Link to="/crm" className="commerceBrand">
          Satsunic<span>Go</span>
          <small>Vận hành</small>
        </Link>
        {nav}
        <div className="commerceSidebarFoot">
          <Link to="/">Website ↗</Link>
          <Link to="/account/security">Bảo mật tài khoản</Link>
        </div>
      </aside>
      <div className="commerceMain">
        <header className="commerceHeader">
          <button
            className="commerceMobileMenu"
            type="button"
            aria-label="Mở menu"
            onClick={() => setPopup("menu")}
          >
            ☰
          </button>
          <div className="commerceBreadcrumb">
            {module?.label ?? "Vận hành"}
            <span> / </span>
            {current?.label}
          </div>
          <div className="commerceHeaderTools">
            <button
              className="commerceGlobalSearch"
              type="button"
              aria-label="Tìm kiếm"
              onClick={() => setPopup("search")}
            >
              ⌕ <span>Tìm kiếm</span> <kbd>⌘ K</kbd>
            </button>
            {createPages.length > 0 && (
              <button
                className="commercePrimary"
                type="button"
                onClick={() => setPopup("create")}
              >
                + Tạo mới
              </button>
            )}
            {roles.some((role) => manage.includes(role)) && (
              <Link
                className="commerceHeaderLink"
                to="/crm/settings/notifications"
                aria-label="Thông báo"
              >
                Thông báo
              </Link>
            )}
            <AccountProfile
              user={user}
              signOut={async () => {
                signOut();
              }}
              busy={busy}
              onOpen={closable}
              navigationOpen={popup === "menu"}
            />
          </div>
        </header>
        {module && (
          <nav aria-label={module.label} className="commerceTabs">
            {module.pages.map((page) => (
              <NavLink
                end
                key={page.path}
                to={`/crm/${module.id}/${page.path}`}
                className={
                  current?.path === page.path ? "commerceTabActive" : undefined
                }
              >
                {page.label}
              </NavLink>
            ))}
          </nav>
        )}
        <main className="commerceBody workspaceContent">
          <Suspense
            fallback={
              <LoadingState variant="panel">Đang mở công việc…</LoadingState>
            }
          >
            {screen()}
          </Suspense>
        </main>
      </div>
      <dialog
        ref={dialog}
        className="commerceDialog commercePopup"
        onCancel={(event) => {
          event.preventDefault();
          closable();
        }}
        onClose={closable}
      >
        <div className="commercePopupTop">
          <button type="button" onClick={closable} aria-label="Đóng">
            ×
          </button>
        </div>
        {popup === "menu" ? (
          nav
        ) : popup === "search" ? (
          <Search roles={roles} close={closable} />
        ) : popup === "create" ? (
          <>
            <h2>Tạo công việc</h2>
            <ul className="commerceSearchList">
              {createPages.map((page) => (
                <li key={page.path}>
                  <button
                    type="button"
                    onClick={() => {
                      closable();
                      navigate(page.path);
                    }}
                  >
                    {page.label}
                  </button>
                </li>
              ))}
              {roles.some((role) => manage.includes(role)) && (
                <li>
                  <Link to="/crm/analytics/stock-health" onClick={closable}>
                    Bổ sung tồn kho theo nhà cung cấp
                  </Link>
                </li>
              )}
              {roles.includes("OWNER") && (
                <li>
                  <Link to="/crm/settings/team" onClick={closable}>
                    Mời nhân viên
                  </Link>
                </li>
              )}
            </ul>
          </>
        ) : null}
      </dialog>
    </section>
  );
}

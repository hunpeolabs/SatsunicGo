import { usePurchaseConfig } from "../shared/purchase-config";
import { staffRoles } from "../shared/staff-access";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import type { User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../shared/firebase";
import { preloadNavigation } from "./route-modules";
import { useCart } from "../features/cart/cart-store";
import { CartIcon } from "../features/cart/AddToCart";
const navigation = [
  ["Sản phẩm", "/products"],
  ["Mua hộ theo yêu cầu", "/request"],
  ["Phí dịch vụ", "/fees"],
  ["Thành viên", "/membership"],
  ["Bài viết", "/posts"],
  ["Hỗ trợ", "/support"],
] as const;
const accountNavigation = [
  ["Hồ sơ và địa chỉ", "/account/profile"],
  ["Đơn của tôi", "/account"],
  ["Gửi yêu cầu mua hộ", "/request"],
  ["Thành viên", "/membership"],
  ["Hỗ trợ", "/support"],
  ["Bảo mật tài khoản", "/account/security"],
] as const;
export function AccountProfile({
  user,
  signOut,
  busy,
  onOpen,
  navigationOpen,
}: {
  user: User;
  signOut: () => Promise<void>;
  busy: boolean;
  onOpen: () => void;
  navigationOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const google = user.providerData.find(
    (provider) => provider.providerId === "google.com",
  );
  const name =
    google?.displayName?.trim() ||
    user.displayName?.trim() ||
    "Tài khoản của bạn";
  const photo = google?.photoURL || user.photoURL;
  const email = google?.email?.trim() || user.email?.trim();
  const safePhoto = photo?.startsWith("https://") ? photo : null;
  const initials =
    name === "Tài khoản của bạn"
      ? "SG"
      : name
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => Array.from(word)[0])
          .join("")
          .toLocaleUpperCase("vi-VN");
  useEffect(() => {
    setOpen(false);
  }, [location.key, user.uid]);
  useEffect(() => {
    if (navigationOpen) setOpen(false);
  }, [navigationOpen]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div
      className="accountProfile"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="accountProfileTrigger"
        ref={trigger}
        aria-expanded={open}
        aria-controls="customer-account-navigation"
        aria-label={
          name === "Tài khoản của bạn" ? name : `Tài khoản của ${name}`
        }
        onClick={() => {
          if (!open) onOpen();
          setOpen((value) => !value);
        }}
      >
        <span className="accountAvatar" aria-hidden="true">
          {safePhoto && failedPhoto !== safePhoto ? (
            <img
              src={safePhoto}
              alt=""
              width="36"
              height="36"
              referrerPolicy="no-referrer"
              onError={() => setFailedPhoto(safePhoto)}
            />
          ) : (
            initials
          )}
        </span>
        <span className="accountProfileName">{name}</span>
        <svg
          className="accountChevron"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m4 6 4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div
          className="accountDropdown"
          onPointerOver={preloadNavigation}
          onFocusCapture={preloadNavigation}
        >
          <div className="accountIdentity">
            <strong>{name}</strong>
            {email && <span>{email}</span>}
            {google && <span>Google</span>}
          </div>
          <nav
            id="customer-account-navigation"
            aria-label="Chức năng tài khoản"
          >
            {accountNavigation.map(([label, path]) => (
              <Link key={path} to={path} onClick={() => setOpen(false)}>
                {label}
                <span aria-hidden="true">↗</span>
              </Link>
            ))}
          </nav>
          <div className="accountSignOut">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                void signOut();
              }}
            >
              {busy ? "Đang đăng xuất…" : "Đăng xuất"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export function SiteHeader({
  user,
  signIn,
  signOut,
  busy,
  signInReady,
}: {
  user: User | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  busy: boolean;
  signInReady: boolean;
}) {
  const { cart, loading, error, cached, guestItems } = useCart();
  const cartCount = [...cart.items, ...guestItems].reduce(
    (sum, item) => sum + item.quantity,
    0,
  );
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const primaryNavigation = useRef<HTMLElement>(null);
  const focusMenuOnOpen = useRef(false);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    let small = false;
    const scroll = () => {
      if (window.scrollY > 32) small = true;
      else if (window.scrollY < 8) small = false;
      setCompact(small);
    };
    scroll();
    window.addEventListener("scroll", scroll, { passive: true });
    return () => window.removeEventListener("scroll", scroll);
  }, []);
  const [staffId, setStaffId] = useState("");
  useEffect(() => {
    if (!user || !db) return;
    return onSnapshot(
      doc(db, "staffAccess", user.uid),
      (s) => setStaffId(staffRoles(s.data()) !== null ? user.uid : ""),
      () => setStaffId(""),
    );
  }, [user]);
  const { pathname } = useLocation();
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    if (focusMenuOnOpen.current) {
      primaryNavigation.current?.querySelector<HTMLAnchorElement>("a")?.focus();
      focusMenuOnOpen.current = false;
    }
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    const media = window.matchMedia("(min-width: 1201px)");
    const resize = () => {
      if (media.matches) setOpen(false);
    };
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !header.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", outside);
    media.addEventListener("change", resize);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
      media.removeEventListener("change", resize);
    };
  }, [open]);
  return (
    <header
      ref={header}
      className="topbar"
      data-menu-open={open}
      data-compact={compact}
    >
      <div className="navShell">
        <Link
          className="brand"
          to="/"
          aria-label="SatsunicGo — Trang chủ"
          onClick={() => setOpen(false)}
        >
          <svg
            className="brandMark"
            viewBox="0 0 32 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m16 3 12 7-12 7-12-7 12-7Z" />
            <path d="M4 10v13l12 7 12-7V10M16 17v13M10 6l12 7" />
          </svg>
          <span className="brandWord">
            Satsunic<span>Go</span>
          </span>
        </Link>
        <nav
          ref={primaryNavigation}
          className="primaryNavigation"
          id="primary-navigation"
          aria-label="Điều hướng chính"
          data-open={open}
          onPointerOver={preloadNavigation}
          onFocusCapture={preloadNavigation}
        >
          {navigation.map(([label, path]) => (
            <NavLink
              key={path}
              to={path}
              className={
                path === "/request"
                  ? "requestNav"
                  : path === "/products"
                    ? "catalogNav"
                    : undefined
              }
              onClick={() => setOpen(false)}
            >
              {label}
            </NavLink>
          ))}
          {user && staffId === user.uid && (
            <NavLink to="/crm" onClick={() => setOpen(false)}>
              CRM
            </NavLink>
          )}
        </nav>
        <div className="headerActions">
          <NavLink
            className="headerCart107"
            to="/cart"
            onClick={() => setOpen(false)}
            aria-label={
              error && cached
                ? "Giỏ hàng chưa tải được"
                : loading
                  ? "Giỏ hàng đang tải"
                  : cached
                    ? `Giỏ hàng, ${cartCount} sản phẩm từ bản lưu`
                    : `Giỏ hàng, ${cartCount} sản phẩm`
            }
          >
            <CartIcon />
            {!loading && !(error && cached) && cartCount > 0 && (
              <span aria-hidden="true">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </NavLink>
          <Link
            className="headerRequest"
            to="/request"
            onPointerEnter={preloadNavigation}
            onFocus={preloadNavigation}
            onClick={() => setOpen(false)}
          >
            Mua hộ theo yêu cầu
          </Link>
          {user ? (
            <AccountProfile
              key={user.uid}
              user={user}
              signOut={signOut}
              busy={busy}
              onOpen={() => setOpen(false)}
              navigationOpen={open}
            />
          ) : (
            <button
              type="button"
              className="headerSignIn"
              disabled={!signInReady || busy}
              onClick={() => { setOpen(false); void signIn(); }}
            >
              Đăng nhập
            </button>
          )}
          <button
            type="button"
            className="menuToggle"
            ref={toggle}
            aria-controls="primary-navigation"
            aria-expanded={open}
            aria-label={open ? "Đóng menu" : "Mở menu"}
            onClick={(event) => {
              focusMenuOnOpen.current = !open && event.detail === 0;
              setOpen((value) => !value);
            }}
          >
            <span aria-hidden="true" />
            <span aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
export function SiteFooter() {
  const { config, loading } = usePurchaseConfig();
  const messengerUrl = config?.messengerUrl;
  const zaloUrl = config?.zaloUrl;
  const chatUrl = messengerUrl || zaloUrl;
  const chatLabel = messengerUrl
    ? "Chat với người mua hộ qua Messenger"
    : zaloUrl
      ? "Chat với người mua hộ qua Zalo"
      : "Liên hệ hỗ trợ (Messenger chưa được cấu hình)";
  const chatIcon = messengerUrl || !zaloUrl ? (
    <svg
      aria-hidden="true"
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="currentColor"
      data-icon="messenger"
    >
      <path
        fillRule="evenodd"
        d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.2 5.43 3.16 7.16.16.14.25.35.25.56l.05 1.77c.02.56.58.93 1.09.7l1.98-.88c.17-.07.35-.08.52-.04.94.26 1.93.4 2.95.4 5.64 0 10-4.13 10-9.7S17.64 2 12 2Zm6 7.44-2.94 4.66a1.5 1.5 0 0 1-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.19-.69-.64l2.94-4.66a1.5 1.5 0 0 1 2.17-.4l2.34 1.75a.6.6 0 0 0 .72 0l3.16-2.4c.42-.32.97.19.69.64Z"
      />
    </svg>
  ) : (
    <svg
      aria-hidden="true"
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.1-3.3A7.5 7.5 0 1 1 20 11.5Z" />
      <path d="M9 11.5h7M9 14.5h4" />
    </svg>
  );
  return (
    <footer className="siteFooter compactFooter">
      {chatUrl ? (
        <a
          className="purchaseSupportChat"
          aria-label={chatLabel}
          title={chatLabel}
          href={chatUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {chatIcon}
        </a>
      ) : loading ? (
        <button
          type="button"
          className="purchaseSupportChat"
          aria-label="Đang tải thông tin liên hệ"
          title="Đang tải thông tin liên hệ"
          disabled
        >
          {chatIcon}
        </button>
      ) : (
        <Link
          className="purchaseSupportChat"
          aria-label={chatLabel}
          title={chatLabel}
          to="/support"
        >
          {chatIcon}
        </Link>
      )}
      <div className="compactFooterInner">
        <div className="footerBrandBlock">
          <Link className="brand" to="/">
            Satsunic<span>Go</span>
          </Link>
          <span className="footerAttribution">by HunpeoLabs</span>
        </div>
        <nav aria-label="Thông tin và hỗ trợ">
          <Link to="/support">Hỗ trợ</Link>
          <Link to="/privacy">Quyền riêng tư</Link>
          <Link to="/terms">Điều khoản & hoàn tiền</Link>
          <Link to="/restricted">Hàng hạn chế</Link>
        </nav>
      </div>
      <div className="footerLegalRow">
        <p>© {new Date().getFullYear()} HunpeoLabs.</p>
      </div>
    </footer>
  );
}

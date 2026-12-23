import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { LoadingBar } from "../../shared/Loading";
import { dismissGoogleLogin, googleLoginSnapshot, subscribeGoogleLogin } from "./google-popup-login";
import "./google-login-dialog.css";

export function GoogleLoginDialog({ retry }: { retry: () => void }) {
  const state = useSyncExternalStore(subscribeGoogleLogin, googleLoginSnapshot, googleLoginSnapshot);
  const recoveryOpen = state.open && !state.busy && Boolean(state.error);
  const dialog = useRef<HTMLDialogElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const copyGeneration = useRef(0);
  useEffect(() => {
    const element = dialog.current;
    if (!recoveryOpen || !element) return;
    const previous = document.activeElement;
    setCopyStatus("");
    element.showModal();
    element.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    return () => {
      ++copyGeneration.current;
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, [recoveryOpen]);
  async function copyLink() {
    const generation = ++copyGeneration.current;
    try {
      // The current URL may contain private order or invitation information.
      await navigator.clipboard.writeText(window.location.origin);
      if (generation === copyGeneration.current) setCopyStatus("Đã sao chép địa chỉ website.");
    } catch {
      if (generation === copyGeneration.current)
        setCopyStatus("Chưa sao chép được. Hãy mở SatsunicGo bằng trình duyệt.");
    }
  }
  return createPortal(
    <>
    {state.open && state.busy && (
      <div className="googleLoginProgress">
        <div role="status">
          <LoadingBar />
          <span>Đang đăng nhập với Google…</span>
        </div>
        <button type="button" onClick={dismissGoogleLogin} aria-label="Ẩn thông báo đăng nhập">×</button>
      </div>
    )}
    <dialog ref={dialog} className="googleLoginDialog" aria-labelledby="google-login-title" aria-describedby="google-login-description" onCancel={(event) => { event.preventDefault(); dismissGoogleLogin(); }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        // Keep keyboard navigation predictable even when Safari's system
        // preference excludes buttons from its default tab order.
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        if (!buttons.length) return;
        event.preventDefault();
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }}>
      <h2 id="google-login-title" tabIndex={-1}>Đăng nhập với Google</h2>
      <p id="google-login-description" role="alert">{state.error}</p>
      <div className="googleLoginActions">
        <button type="button" className="primary" onClick={retry}>Thử lại với Google</button>
        {state.browserHelp && <button type="button" className="googleLoginCopy" onClick={() => void copyLink()}>Sao chép địa chỉ website</button>}
        <button type="button" onClick={dismissGoogleLogin}>Quay lại trang</button>
      </div>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </dialog></>, document.body,
  );
}

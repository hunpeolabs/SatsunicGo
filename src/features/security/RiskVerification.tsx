import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  cancelRiskVerification,
  finishRiskVerification,
  riskUnavailable,
  riskVerificationSnapshot,
  subscribeRiskVerification,
} from "../../shared/risk-client";
import "./risk-verification.css";

export function RiskVerification({
  pageKey,
  uid,
}: {
  pageKey: string;
  uid: string | null;
}) {
  const state = useSyncExternalStore(
    subscribeRiskVerification,
    riskVerificationSnapshot,
    riskVerificationSnapshot,
  );
  const dialog = useRef<HTMLDialogElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const vi = document.documentElement.lang !== "en";
  useEffect(() => () => cancelRiskVerification(), [pageKey, uid]);
  useEffect(() => {
    if (!state || !dialog.current) return;
    const element = dialog.current,
      previous = state.focusTarget ?? document.activeElement;
    // Ask is the pending task's content; authentication/action modals still block.
    if (document.querySelector('dialog[open]:not([data-risk-context="ask"])')) {
      finishRiskVerification(state.id, undefined, riskUnavailable());
      return;
    }
    element.showModal();
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== location.origin ||
        event.source !== frame.current?.contentWindow ||
        event.data?.type !== "risk-verification" ||
        event.data.id !== state.id
      )
        return;
      if (event.data.kind === "ready") {
        frame.current?.contentWindow?.postMessage(
          {
            type: "risk-start",
            id: state.id,
            key: state.challenge.siteKey,
            action: state.challenge.action,
            language: vi ? "vi" : "en",
          },
          location.origin,
        );
      } else if (
        event.data.kind === "token" &&
        typeof event.data.token === "string" &&
        event.data.token.length <= 12000
      )
        finishRiskVerification(state.id, event.data.token);
      else if (event.data.kind === "cancel") finishRiskVerification(state.id);
      else if (event.data.kind === "error" || event.data.kind === "expired")
        finishRiskVerification(state.id, undefined, riskUnavailable());
    };
    window.addEventListener("message", receive);
    const hide = () => cancelRiskVerification();
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("message", receive);
      window.removeEventListener("pagehide", hide);
      element.close();
      // Let the original action's finally re-enable its button before restoring focus.
      requestAnimationFrame(() => {
        if (previous instanceof HTMLElement && previous.isConnected)
          previous.focus({ preventScroll: true });
      });
    };
  }, [state, vi]);
  if (!state) return null;
  return createPortal(
    <dialog
      ref={dialog}
      className="riskVerification"
      aria-labelledby="risk-title"
      aria-describedby="risk-description"
      onCancel={(event) => {
        event.preventDefault();
        cancelRiskVerification();
      }}
    >
      <header>
        <h2 id="risk-title">
          {vi ? "Xác minh để tiếp tục" : "Verify to continue"}
        </h2>
        <p id="risk-description">
          {vi
            ? "Hoàn thành thử thách của Google để tiếp tục."
            : "Complete Google's challenge to continue."}
        </p>
      </header>
      <div className="riskVerificationFrame">
        <iframe
          key={state.id}
          ref={frame}
          src={`/risk-verification.html?id=${state.id}`}
          title={vi ? "Xác minh Google" : "Google verification"}
          referrerPolicy="no-referrer"
          onLoad={() =>
            frame.current?.contentWindow?.postMessage(
              {
                type: "risk-start",
                id: state.id,
                key: state.challenge.siteKey,
                action: state.challenge.action,
                language: vi ? "vi" : "en",
              },
              location.origin,
            )
          }
        />
      </div>
      <footer>
        <button type="button" onClick={cancelRiskVerification}>
          {vi ? "Quay lại" : "Go back"}
        </button>
        <small>
          {vi ? "Áp dụng " : "Protected by reCAPTCHA. "}
          <a
            href="https://policies.google.com/privacy"
            target="_blank"
            rel="noopener noreferrer"
          >
            {vi ? "Quyền riêng tư" : "Privacy"}
          </a>
          {vi ? " và " : " and "}
          <a
            href="https://policies.google.com/terms"
            target="_blank"
            rel="noopener noreferrer"
          >
            {vi ? "Điều khoản của Google" : "Google Terms"}
          </a>
          .
        </small>
      </footer>
    </dialog>,
    document.body,
  );
}

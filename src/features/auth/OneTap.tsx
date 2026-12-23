import { useEffect, useRef } from "react";
import {
  GoogleAuthProvider,
  signInWithCredential,
  type User,
} from "firebase/auth";
import { auth } from "../../shared/firebase";
import { captureMfa, pendingMfa, subscribeMfa } from "./mfa";
import { googleLoginSnapshot, googlePopupLogin, subscribeGoogleLogin } from "./google-popup-login";
import {
  createOneTapController,
  type OneTapIdentity,
} from "./one-tap-controller";
function identity() {
  return (
    window as unknown as { google?: { accounts?: { id?: OneTapIdentity } } }
  ).google?.accounts?.id;
}
let loader: Promise<void> | null = null;
function load() {
  if (identity()) return Promise.resolve();
  if (!loader)
    loader = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      const timer = setTimeout(() => {
        script.remove();
        loader = null;
        reject(Error("ONE_TAP_TIMEOUT"));
      }, 10000);
      script.onload = () => {
        clearTimeout(timer);
        if (identity()) resolve();
        else {
          script.remove();
          loader = null;
          reject(Error("ONE_TAP_UNAVAILABLE"));
        }
      };
      script.onerror = () => {
        clearTimeout(timer);
        script.remove();
        loader = null;
        reject(Error("ONE_TAP_UNAVAILABLE"));
      };
      document.head.appendChild(script);
    });
  return loader;
}
export function OneTap({
  user,
  ready,
}: {
  user: User | null;
  ready: boolean;
}) {
  const hadSession = useRef(false);
  useEffect(() => {
    if (user) hadSession.current = true;
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (
      !auth ||
      !ready ||
      user ||
      hadSession.current ||
      !clientId ||
      import.meta.env.VITE_USE_EMULATORS === "true"
    )
      return;
    let active = true;
    let dispose: (() => void) | undefined;
    // One Tap is optional. A deliberate sign-in or MFA challenge takes priority.
    const stopPrompt = () => {
      if (googleLoginSnapshot().busy || pendingMfa()) {
        active = false;
        dispose?.();
        dispose = undefined;
      }
    };
    const stopLogin = subscribeGoogleLogin(stopPrompt);
    const stopMfa = subscribeMfa(stopPrompt);
    stopPrompt();
    void load()
      .then(() => {
        if (!active) return;
        const id = identity();
        if (!id) return;
        dispose = createOneTapController(
          id,
          clientId,
          (credential) => googlePopupLogin(
            () => signInWithCredential(auth!, GoogleAuthProvider.credential(credential)),
            (error) => captureMfa(error, auth),
          ),
          () => { /* The shared sign-in recovery screen owns exchange failures. */ },
        );
        if (!active) dispose();
      })
      .catch(() => { /* The explicit Google sign-in button remains available. */ });
    return () => {
      active = false;
      stopLogin();
      stopMfa();
      dispose?.();
    };
  }, [user, ready]);
  return null;
}

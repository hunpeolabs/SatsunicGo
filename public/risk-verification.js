/* First-party disposable document; Google owns its widget and challenge UI. */
const id = Number(new URLSearchParams(location.search).get("id"));
let started = false,
  settled = false;
function send(kind, token) {
  if (settled || parent === window) return;
  if (kind !== "ready") settled = true;
  parent.postMessage(
    { type: "risk-verification", id, kind, ...(token ? { token } : {}) },
    location.origin,
  );
}
window.addEventListener("message", (event) => {
  if (
    started ||
    event.origin !== location.origin ||
    event.source !== parent ||
    event.data?.type !== "risk-start" ||
    event.data.id !== id
  )
    return;
  const { key, action, language } = event.data;
  if (
    !/^[A-Za-z0-9_-]{20,100}$/.test(key ?? "") ||
    !/^[a-z_]{2,40}$/.test(action ?? "")
  ) {
    send("error");
    return;
  }
  started = true;
  const status = document.getElementById("status");
  status.textContent =
    language === "en" ? "Loading verification…" : "Đang tải xác minh…";
  const script = document.createElement("script");
  script.src = `https://www.google.com/recaptcha/enterprise.js?render=explicit&hl=${language === "en" ? "en" : "vi"}`;
  script.onerror = () => send("error");
  script.onload = () => {
    if (settled) return;
    if (!window.grecaptcha?.enterprise) {
      send("error");
      return;
    }
    window.grecaptcha.enterprise.ready(() => {
      try {
        const widget = window.grecaptcha.enterprise.render("widget", {
          sitekey: key,
          size: "invisible",
          action,
          "expired-callback": () => send("expired"),
          "error-callback": () => send("error"),
        });
        status.textContent = "";
        window.grecaptcha.enterprise
          .execute(widget)
          .then((token) => send("token", token))
          .catch(() => send("cancel"));
      } catch {
        send("error");
      }
    });
  };
  document.head.append(script);
});
if (Number.isSafeInteger(id) && id > 0 && parent !== window) send("ready");

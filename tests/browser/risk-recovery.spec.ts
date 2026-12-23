// Actual application components; backend risk decisions, business writes and Google SDK are synthetic. No provider assessment or paid AI.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
const base =
  process.env.RECAPTCHA_E2E_ARTIFACT_DIR ??
  join(tmpdir(), "satsunicgo-risk-e2e");
const runtime = fileURLToPath(
  new URL("./fixtures/risk-recovery/runtime.mjs", import.meta.url),
);
declare global {
  interface Window {
    qaRisk: {
      calls: Array<{ name: string; action: string; operationId?: string }>;
      businessWrites: number;
      verifies: number;
      error?: string;
      scoreFinish: (token: string) => void;
      unmount: () => void;
    };
  }
}
async function mount(
  page: Page,
  surface: string,
  mode = "challenge",
  width = 1280,
) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("https://**/*", (r) => r.abort());
  await page.route("**/__risk-fixture.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: readFileSync(runtime, "utf8"),
    }),
  );
  await page.route("**/src/shared/firebase.ts*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "export * from '/__risk-fixture.js';",
    }),
  );
  await page.route("**/*firebase_firestore.js*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "export {doc,collection,query,where,limit,orderBy,documentId,startAfter,getDocs,getDoc,getDocFromServer,getDocsFromServer,onSnapshot} from '/__risk-fixture.js'",
    }),
  );
  await page.route("**/*firebase_auth.js*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "export {onAuthStateChanged} from '/__risk-fixture.js';",
    }),
  );
  await page.route("**/src/features/cart/cart-store.tsx*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "import{cartValue}from'/__risk-fixture.js';export const useCart=()=>cartValue;",
    }),
  );
  await page.route("**/src/shared/feedback.tsx*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "export const notify=()=>{},withProgress=fn=>fn();",
    }),
  );
  await page.route(
    "**/src/features/notifications/NotificationPreferences.tsx*",
    (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: "export const CheckoutNotificationChoices=()=>null,NotificationSaveStatus=()=>null;",
      }),
  );
  await page.route(
    "**/src/features/notifications/use-notification-preferences.ts*",
    (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: "export const useNotificationPreferences=()=>({dirty:false,save:async()=>{}});",
      }),
  );
  const mocks = {
    Commerce:
      "export {commerce as mockCommerce}from'/__risk-fixture.js';import{commerce}from'/__risk-fixture.js';export const useAskCommerce=()=>commerce,CommercePanel=()=>null,askReadinessMessage=()=>'';",
    useActionPreview:
      "import{commerce}from'/__risk-fixture.js';export const useActionPreview=()=>({commerce,invalidate(){},preview:null,hideReview(){},status:'ready',notice:''});",
    ImageIntake:
      "export const useAskImages=()=>({photos:[],working:false,error:null,prepare:async()=>[],add(){},remove(){},markSent(){},hasReferencePhotos:false});",
    CustomerWorkspace: "export const CustomerWorkspace=()=>null;",
    AnswerFeedback: "export const AnswerFeedback=()=>null;",
    ActionWindow: "export const ActionWindow=()=>null,actionLabel=()=>'';",
    CatalogChat: "export const CatalogChat=()=>null;",
    WebDiscovery: "export const WebDiscovery=()=>null;",
    CatalogSearch: "export const CatalogSearch=()=>null;",
    "catalog-search":
      "export const searchPublishedCatalog=async()=>({rows:[],hasMore:false,stale:false,cursor:null});",
    transport:
      "import{callService}from'/__risk-fixture.js';export const askRateLimited=()=>false,askService=(data,signal)=>callService('ask',data,'inline',{signal});",
  };
  for (const [name, body] of Object.entries(mocks))
    await page.route(
      `**/src/features/ask/${name}.${name === "useActionPreview" || name === "catalog-search" || name === "transport" ? "ts" : "tsx"}*`,
      (r) => r.fulfill({ contentType: "text/javascript", body }),
    );
  await page.route("**/src/shared/analytics.ts*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "export const trackAsk=()=>{},trackProduct=()=>{};",
    }),
  );
  await page.route("https://www.google.com/recaptcha/enterprise.js*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: "let done,fail;window.grecaptcha={enterprise:{ready:fn=>fn(),render:()=>0,execute:()=>new Promise((resolve,reject)=>{done=resolve;fail=reject;const b=document.createElement('button');b.textContent='Complete synthetic verification';b.onclick=()=>done('synthetic-challenge-token');document.body.append(b);document.addEventListener('keydown',e=>{if(e.key==='Escape')fail(Error('synthetic close'))})})}};",
    }),
  );
  const source = await (
      await page.request.get("/src/features/security/RiskVerification.tsx")
    ).text(),
    entry = await (await page.request.get("/src/app/main.tsx")).text(),
    react = source.match(/from "([^" ]*\/react\.js[^" ]*)"/)?.[1],
    root = entry.match(/from "([^" ]*react-dom_client[^" ]*)"/)?.[1];
  expect(react).toBeTruthy();
  expect(root).toBeTruthy();
  const routerSource = await (
    await page.request.get("/src/features/requests/RequestForm.tsx")
  ).text();
  const router = routerSource.match(
    /from "([^" ]*react-router-dom[^" ]*)"/,
  )?.[1];
  expect(router).toBeTruthy();
  const component =
    surface === "request"
      ? "const{RequestForm}=await import('/src/features/requests/RequestForm.tsx');const node=React.createElement(RequestForm,{user:auth.currentUser,signIn:async()=>{}})"
      : surface === "checkout"
        ? "const{PurchaseCheckout}=await import('/src/features/cart/purchase-checkout.tsx');const node=React.createElement(PurchaseCheckout,{user:auth.currentUser,signIn:()=>{}})"
        : surface === "ask"
          ? "const{Ask}=await import('/src/features/ask/Ask.tsx');const node=React.createElement(Ask)"
          : "const{GuestOrderTracking}=await import('/src/features/ask/GuestOrderTracking.tsx');function Tracking(){const[t,set]=React.useState(null);return React.createElement('div',null,React.createElement('input',{'aria-label':'Tracking input',defaultValue:'SGT-'+ 'a'.repeat(64)}),React.createElement('button',{onClick:()=>callService('publicOrderTracking',{code:'SGT-'+'a'.repeat(64)},'inline',{riskInteractive:true}).then(set).catch(e=>window.qaRisk.error=e.code)},'Track synthetic order'),t&&React.createElement(GuestOrderTracking,{tracking:t}))};const node=React.createElement(Tracking)";
  await page.route("**/__risk-e2e?*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<meta name="viewport" content="width=device-width,initial-scale=1"><html lang="vi"><div id="root"></div><script type="module">import '/src/styles/global.css';import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;import React from '${react}';import ReactDOM from '${root}';import{auth,callService}from'/__risk-fixture.js';const{MemoryRouter}=await import('${router}');const{RiskVerification}=await import('/src/features/security/RiskVerification.tsx');${component};const view=ReactDOM.createRoot(document.getElementById('root'));window.qaRisk.unmount=()=>view.unmount();view.render(React.createElement(MemoryRouter,null,React.createElement('main',null,React.createElement('p',null,'Synthetic backend and Google fixture; actual application components'),node,React.createElement(RiskVerification,{pageKey:'fixture',uid:auth.currentUser.uid}))));</script></html>`,
    }),
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/__risk-e2e?surface=${surface}&mode=${mode}`);
  await expect(page.locator("main"))
    .toBeVisible()
    .catch((e) => {
      throw Error(
        "Fixture mount errors: " + JSON.stringify(errors) + "; " + e.message,
      );
    });
  return errors;
}
async function start(page: Page, surface: string) {
  if (surface === "request") {
    await page
      .getByLabel("Tên, link hoặc ảnh sản phẩm", { exact: true })
      .fill("KEEP-RISK-REQUEST");
    await page
      .getByRole("textbox", { name: /Giá bạn đã tìm hiểu/ })
      .fill("10.00");
    await page.getByRole("button", { name: "Tiếp tục →", exact: true }).click();
    await page.getByLabel("Ghi chú", { exact: true }).fill("KEEP-RISK-NOTES");
    await page.getByRole("button", { name: "Tiếp tục →", exact: true }).click();
    await page
      .getByRole("button", { name: "Thêm vào giỏ hàng →", exact: true })
      .click();
  } else if (surface === "checkout") {
    await page.locator("#purchase-recipient").fill("Synthetic recipient");
    await page.locator("#purchase-phone").fill("0900000000");
    await page.locator("#purchase-provinceCode").fill("Ho Chi Minh");
    await page
      .locator("#purchase-provinceCode-options")
      .getByRole("option")
      .first()
      .click();
    await page.locator("#purchase-communeCode").fill("Ben Thanh");
    await page
      .locator("#purchase-communeCode-options")
      .getByRole("option")
      .first()
      .click();
    await page.locator("#purchase-street").fill("10 Synthetic street");
    await page
      .getByRole("button", { name: "Xem tổng quan →", exact: true })
      .click();
    await page.locator("input[type=checkbox]").last().check();
    await page
      .getByRole("button", { name: "Xác nhận & thanh toán", exact: true })
      .click();
  } else if (surface === "ask") {
    const input = page
      .getByRole("textbox", { name: "Hỏi SatsunicGo" })
      .filter({ visible: true });
    await input.fill("giải thích vì sao mắt nhìn thấy màu xanh");
    await input.press("Enter");
  } else
    await page.getByRole("button", { name: "Track synthetic order" }).click();
}
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Xác minh để tiếp tục", exact: true });
for (const surface of ["request", "checkout", "ask", "tracking"])
  for (const scenario of ["cancel", "complete", "unknown", "admitted"])
    test(`${surface} conditional ${scenario}`, async ({ page }, info) => {
      const errors = await mount(
        page,
        surface,
        ["unknown", "admitted"].includes(scenario) ? scenario : "challenge",
        surface === "tracking" ? 320 : 1280,
      );
      await start(page, surface);
      await expect(dialog(page)).toBeVisible();
      expect(
        await dialog(page).evaluate(
          (el) => getComputedStyle(el, "::backdrop").backdropFilter,
        ),
      ).toContain("blur");
      if (scenario === "cancel") {
        await dialog(page)
          .getByRole("button", { name: "Quay lại", exact: true })
          .click();
        await expect(dialog(page)).not.toBeVisible();
        expect(await page.evaluate(() => window.qaRisk.businessWrites)).toBe(0);
        expect(await page.evaluate(() => window.qaRisk.verifies)).toBe(0);
        if (surface === "request")
          await expect(
            page
              .getByRole("region", { name: "Tóm tắt yêu cầu", exact: true })
              .getByText("KEEP-RISK-NOTES", { exact: true }),
          ).toBeVisible();
        if (surface === "ask")
          await expect(
            page
              .getByRole("textbox", { name: "Hỏi SatsunicGo" })
              .filter({ visible: true }),
          ).toHaveValue("giải thích vì sao mắt nhìn thấy màu xanh");
        if (surface === "ask")
          await expect(
            page
              .getByRole("textbox", { name: "Hỏi SatsunicGo" })
              .filter({ visible: true }),
          ).toBeFocused();
      } else {
        await page
          .frameLocator('iframe[title="Xác minh Google"]')
          .getByRole("button", { name: "Complete synthetic verification" })
          .click();
        await expect(dialog(page)).not.toBeVisible();
        await expect
          .poll(() => page.evaluate(() => window.qaRisk.businessWrites))
          .toBe(1);
        expect(await page.evaluate(() => window.qaRisk.verifies)).toBe(1);
        if (
          ["unknown", "admitted"].includes(scenario) &&
          ["request", "checkout"].includes(surface)
        ) {
          if (surface === "request")
            expect(
              await page.evaluate(() =>
                sessionStorage.getItem(
                  "request-cart-pending:synthetic-risk-owner",
                ),
              ),
            ).not.toBeNull();
          const before = await page.evaluate(
            () => window.qaRisk.calls.at(-1)?.operationId,
          );
          expect(before).toEqual(expect.any(String));
          await page
            .getByRole("button", {
              name:
                surface === "request"
                  ? "Kiểm tra lại lần thêm"
                  : "Kiểm tra lần đã gửi",
              exact: true,
            })
            .click();
          await expect
            .poll(() => page.evaluate(() => window.qaRisk.calls.length))
            .toBeGreaterThan(2);
          expect(
            await page.evaluate(() => window.qaRisk.calls.at(-1)?.operationId),
          ).toBe(before);
          expect(await page.evaluate(() => window.qaRisk.businessWrites)).toBe(
            1,
          );
        }
      }
      expect(errors).toEqual([]);
      await page.screenshot({
        path: `${base}/screenshots/risk-${info.project.name}-${surface}-${scenario}.png`,
      });
    });

for (const surface of ["request", "checkout", "ask", "tracking"])
  test(`${surface} allowed never opens risk modal`, async ({ page }) => {
    const errors = await mount(page, surface, "allow");
    await start(page, surface);
    await expect
      .poll(() => page.evaluate(() => window.qaRisk.businessWrites))
      .toBe(1);
    await expect(dialog(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.qaRisk.verifies)).toBe(0);
    expect(errors).toEqual([]);
  });
test("authentication modal blocks risk while Ask context is allowed", async ({
  page,
}) => {
  await mount(page, "ask", "auth-modal");
  await start(page, "ask");
  await expect
    .poll(() => page.evaluate(() => typeof window.qaRisk.scoreFinish))
    .toBe("function");
  await page.evaluate(() => {
    const auth = document.createElement("dialog");
    auth.id = "synthetic-auth";
    auth.innerHTML = "<button>Authentication fixture</button>";
    document.body.append(auth);
    auth.showModal();
    window.qaRisk.scoreFinish("synthetic-score");
  });
  await expect
    .poll(() => page.evaluate(() => window.qaRisk.calls.length))
    .toBe(1);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator("#synthetic-auth")).toBeVisible();
  expect(await page.evaluate(() => window.qaRisk.businessWrites)).toBe(0);
});
test("unmount cancels pending challenge without continuation", async ({
  page,
}) => {
  await mount(page, "request", "challenge");
  await start(page, "request");
  await expect(dialog(page)).toBeVisible();
  await page.evaluate(() => window.qaRisk.unmount());
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.qaRisk.businessWrites)).toBe(0);
  expect(await page.evaluate(() => window.qaRisk.verifies)).toBe(0);
});

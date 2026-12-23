import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

test("staff workspace navigation, responsive pages and a persisted supplier through the browser", async ({
  page,
}) => {
  if (
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:19207" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18207"
  )
    throw Error("Shared demo emulator only.");
  const app = initializeApp(
      { projectId: "demo-satsunicgo" },
      `commerce-browser-${randomUUID()}`,
    ),
    db = getFirestore(app),
    auth = getAuth(app);
  const identity = `vessa-${randomUUID()}`,
    email = `${identity}@example.invalid`,
    supplier = `Nhà cung cấp ${identity}`;
  let uid = "";
  try {
    const response = await page.request.post(
      "http://127.0.0.1:19207/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only",
      {
        data: {
          requestUri: "http://127.0.0.1:5207",
          postBody: new URLSearchParams({
            providerId: "google.com",
            id_token: JSON.stringify({
              sub: identity,
              email,
              email_verified: true,
            }),
          }).toString(),
          returnSecureToken: true,
        },
      },
    );
    expect(response.ok()).toBeTruthy();
    uid = (await response.json()).localId;
    await db
      .doc(`staffAccess/${uid}`)
      .set({ active: true, roles: ["OWNER"], locked: false, version: 1 });
    await db
      .doc(`users/${uid}`)
      .set({ displayName: "CRM acceptance fixture", locked: false });
    await page.goto("/crm");
    // Authenticate using the same SDK and emulated Google provider as EmulatorLogin.
    const moduleSource = await (
      await page.request.get("/src/shared/firebase.ts")
    ).text();
    const sdk = moduleSource.match(
      /from ["']([^"']*firebase_auth\.js[^"']*)["']/,
    )?.[1];
    expect(sdk).toBeTruthy();
    await page.evaluate(
      async ({ sdk, identity, email }) => {
        const load = (path: string) => import(/* @vite-ignore */ path);
        const service = await load("/src/shared/firebase.ts"),
          firebase = await load(sdk!);
        await firebase.signInWithCredential(
          service.auth,
          firebase.GoogleAuthProvider.credential(
            JSON.stringify({ sub: identity, email, email_verified: true }),
          ),
        );
      },
      { sdk, identity, email },
    );
    // Add a local test second factor after sign-in. A fresh provider readback is required by the staff gate.
    await auth.updateUser(uid, {
      multiFactor: {
        enrolledFactors: [
          {
            factorId: "phone",
            uid: randomUUID(),
            phoneNumber: "+15555550199",
            displayName: "Demo verification",
          },
        ],
      },
    });
    await page.reload();
    await expect(
      page.getByRole("navigation", { name: "Các mô-đun vận hành" }),
    ).toBeVisible({ timeout: 30000 });
    // Verify the real callable-backed overview, then exercise the same charts with a nonzero visual fixture.
    await page.goto("/crm/dashboard/overview");
    await expect(
      page.getByRole("heading", { name: "Xu hướng đơn từ kho" }),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      page.getByRole("heading", { name: "Sức khỏe tồn kho" }),
    ).toBeVisible();
    await page.screenshot({
      path: "/private/tmp/vessa-visual-live.png",
      fullPage: true,
      animations: "disabled",
    });
    const daily = Array.from({ length: 30 }, (_, index) => {
      const orders =
        [3, 7, 5, 12, 8, 11, 6, 13, 9, 16][index % 10] + Math.floor(index / 7);
      const reconciledVnd = orders * 145000 + index * 18000;
      return {
        day: new Date(Date.now() - (29 - index) * 86400000)
          .toISOString()
          .slice(0, 10),
        orders,
        delivered: Math.floor(orders * 0.72),
        reconciledVnd,
        refundedVnd: index % 6 === 0 ? 25000 : 0,
      };
    });
    const orders = daily.reduce((sum, row) => sum + row.orders, 0),
      delivered = daily.reduce((sum, row) => sum + row.delivered, 0),
      reconciledVnd = daily.reduce((sum, row) => sum + row.reconciledVnd, 0),
      refundedVnd = daily.reduce((sum, row) => sum + row.refundedVnd, 0);
    const stock = [
      ["Hộp đóng gói", 140, 100, 18, 5],
      ["Bộ bảo vệ hàng", 64, 12, 12, 7],
      ["Túi chống sốc", 92, 78, 12, 0],
      ["Tem nhãn vận chuyển", 48, 8, 12, 5],
      ["Hộp carton nhỏ", 45, 0, 10, 45],
      ["Vật tư đóng kiện", 100, 80, 15, 0],
    ].map(([name, onHand, available, reorderLevel, quarantined], i) => ({
      id: `visual-test-${i}`,
      name,
      code: `TEST-${i + 1}`,
      unit: "cái",
      supplierId: "",
      reorderQuantity: 15,
      reorderLevel,
      onHand,
      reserved: Number(onHand) - Number(available) - Number(quarantined),
      available,
      quarantined,
      onOrder: 0,
      soldUnits: i * 3,
      daysCover: i === 0 ? 27 : null,
    }));
    const visualReport = {
      asOf: Date.now(),
      truncated: false,
      stock,
      countAccuracy: 0.963,
      goalVnd: 50000000,
      expiryAlertDays: 30,
      expiring: [{ id: "visual-lot", name: "Lô thử nghiệm" }],
      sales: {
        orders,
        delivered,
        reconciledVnd,
        refundedVnd,
        averageVnd: Math.round(reconciledVnd / orders),
        businessOrders: 40,
        businessCustomers: 9,
        daily,
        statuses: [
          { status: "delivered", orders: delivered },
          { status: "packed", orders: Math.floor((orders - delivered) / 2) },
          {
            status: "reserved",
            orders: orders - delivered - Math.floor((orders - delivered) / 2),
          },
        ],
        channels: [
          {
            channel: "retail",
            orders: Math.floor(orders * 0.62),
            reconciledVnd: Math.floor(reconciledVnd * 0.62),
          },
          {
            channel: "wholesale",
            orders: Math.floor(orders * 0.28),
            reconciledVnd: Math.floor(reconciledVnd * 0.28),
          },
          {
            channel: "studio",
            orders:
              orders - Math.floor(orders * 0.62) - Math.floor(orders * 0.28),
            reconciledVnd:
              reconciledVnd -
              Math.floor(reconciledVnd * 0.62) -
              Math.floor(reconciledVnd * 0.28),
          },
        ],
        hours: [0, 4, 8, 12, 16, 20].map((start, index) => ({
          start,
          orders:
            index === 5
              ? orders - 6 - 11 - 40 - 67 - 52
              : [6, 11, 40, 67, 52][index],
        })),
      },
      held: [{ id: "visual-lot", name: "Lô thử nghiệm" }],
      expired: [],
      inTransit: 4,
    };
    await page.route("**/commerceReports", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            json: { result: visualReport },
            headers: { "Access-Control-Allow-Origin": "*" },
          })
        : route.continue(),
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/crm/dashboard/overview");
    const trend = page.locator(".commerceVizTrend");
    await expect(
      trend.getByRole("heading", { name: "Xu hướng đơn từ kho" }),
    ).toBeVisible();
    expect(await page.locator(".commerceVizPanel").count()).toBe(6);
    await expect(
      trend.getByRole("button", { name: "Đã đối soát", exact: true }),
    ).toBeVisible();
    await trend
      .getByRole("button", { name: "Đã đối soát", exact: true })
      .click();
    await expect(
      trend.getByRole("button", { name: "Đã đối soát", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const plot = trend.getByRole("group", { name: /Biểu đồ xu hướng/ });
    await plot.focus();
    const dateBefore = await trend.locator("output").innerText();
    await page.keyboard.press("ArrowLeft");
    await expect(trend.locator("output")).not.toHaveText(dateBefore);
    await page.getByRole("button", { name: /Cần bổ sung 2/ }).click();
    await expect(
      page.getByRole("button", { name: /Cần bổ sung 2/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /Cần bổ sung 2/ }).click();
    await trend.getByRole("button", { name: "Số đơn", exact: true }).click();
    await page.screenshot({
      path: "/private/tmp/vessa-visual-dashboard.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.goto("/crm/analytics/sales");
    await expect(
      page.getByRole("heading", { name: "Khung giờ tạo đơn" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /12:00 đến 15:59/ }).click();
    await expect(page.getByText("12:00–15:59 · 67 đơn")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: "/private/tmp/vessa-visual-sales.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/crm/dashboard/overview");
    await expect(
      page.getByRole("heading", { name: "Xu hướng đơn từ kho" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".commerceVizPanel").first()).toHaveCSS(
      "animation-name",
      "none",
    );
    await page.screenshot({
      path: "/private/tmp/vessa-visual-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 820, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.unroute("**/commerceReports");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/crm/purchasing/suppliers");
    await expect(
      page.getByRole("heading", { name: "Nhà cung cấp" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Thêm nhà cung cấp" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Thêm nhà cung cấp" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Tên nhà cung cấp").fill(supplier);
    await form.getByLabel("Người liên hệ").fill("Nhân viên kiểm thử");
    await form.getByRole("button", { name: "Thêm nhà cung cấp" }).click();
    await expect(page.getByRole("heading", { name: supplier })).toBeVisible({
      timeout: 20000,
    });
    const stored = await db
      .collection("commerceSuppliers")
      .where("name", "==", supplier)
      .get();
    expect(stored.size).toBe(1);
    await page.reload();
    await expect(page.getByRole("heading", { name: supplier })).toBeVisible();
    await page.goto("/crm/orders?queue=holds#detail");
    await expect(page).toHaveURL(/\/crm\/orders\/all\?queue=holds#detail/);
    await page.goto("/crm/warehouses/inventory");
    await expect(
      page.getByRole("heading", { name: "Tồn theo vị trí" }),
    ).toBeVisible();
    const pages = [
      "dashboard/overview",
      "dashboard/activity",
      "dashboard/alerts",
      "products/catalog",
      "products/batches",
      "orders/all",
      "orders/board",
      "orders/returns",
      "purchasing/purchase-orders",
      "purchasing/suppliers",
      "purchasing/materials",
      "warehouses/locations",
      "warehouses/transfers",
      "warehouses/counts",
      "analytics/overview",
      "analytics/sales",
      "analytics/stock-health",
      "customers/stockists",
      "customers/shoppers",
      "settings/account",
      "settings/company",
      "settings/team",
      "settings/billing",
      "settings/notifications",
      "help/center",
      "help/tickets",
    ];
    for (const path of pages) {
      await page.goto(`/crm/${path}`);
      await expect(
        page.getByRole("navigation", { name: "Các mô-đun vận hành" }),
        path,
      ).toBeVisible();
      await expect(page.locator(".commerceBody h1").first(), path).toBeVisible({
        timeout: 15000,
      });
      await expect(page.locator(".commerceBody"), path).not.toContainText(
        "Không thể mở công việc",
      );
    }
    await page.goto("/crm/purchasing/suppliers");
    await expect(page.getByRole("button", { name: supplier })).toBeVisible();
    const searchButton = page
      .getByRole("button", { name: "Tìm kiếm", exact: true })
      .first();
    await searchButton.focus();
    await page.keyboard.press("Control+k");
    await expect(
      page.getByRole("heading", { name: "Tìm công việc và hồ sơ" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).not.toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Xuất trang CSV" }).click();
    expect((await download).suggestedFilename()).toBe("suppliers.csv");
    await page.setViewportSize({ width: 820, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.setViewportSize({ width: 1280, height: 800 });
    if ((await db.doc("commerceSkus/e2e005-commerce-kit").get()).exists) {
      await page.goto("/crm/analytics/stock-health");
      const reorder = page.getByRole("link", {
        name: /Lập đơn bổ sung ·.*e2e005-commerce-supplier/,
      });
      await expect(reorder).toBeVisible();
      await reorder.click();
      const draft = page.getByRole("dialog");
      await expect(draft.getByLabel("Nhà cung cấp")).toHaveValue(
        "e2e005-commerce-supplier",
      );
      await expect(draft.getByLabel("Mã hàng")).toHaveValue(
        "e2e005-commerce-kit",
      );
      await draft
        .getByRole("button", { name: "Đóng", exact: true })
        .last()
        .click();
      await page.goto("/crm/purchasing/suppliers");
    }
    await expect(page.getByRole("button", { name: supplier })).toBeVisible();
    await page.screenshot({
      path: "/private/tmp/vessa-crm-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Mở menu" }).click();
    await expect(
      page.getByRole("dialog").getByRole("link", { name: "Mua hàng" }),
    ).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("link", { name: "Mua hàng" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Đơn mua hàng" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    const createPurchase = page.getByRole("button", {
      name: "Lập đơn mua",
      exact: true,
    });
    await createPurchase.hover();
    await expect(createPurchase).toHaveCSS(
      "background-color",
      "rgb(23, 61, 144)",
    );
    await page.screenshot({
      path: "/private/tmp/vessa-crm-mobile.png",
      fullPage: true,
    });
    await db.doc(`staffAccess/${uid}`).update({ active: false });
    await expect(
      page.getByRole("navigation", { name: "Các mô-đun vận hành" }),
    ).not.toBeVisible({ timeout: 15000 });
  } finally {
    if (uid) {
      for (const [collection, field, value] of [
        ["commerceSuppliers", "name", supplier],
        ["auditEvents", "actor", uid],
        ["idempotencyKeys", "actor", uid],
      ]) {
        const rows = await db
          .collection(collection)
          .where(field, "==", value)
          .get();
        for (const row of rows.docs) await row.ref.delete();
      }
      await db.doc(`staffAccess/${uid}`).delete();
      await db.doc(`users/${uid}`).delete();
      await auth.deleteUser(uid);
    }
    await deleteApp(app);
  }
});

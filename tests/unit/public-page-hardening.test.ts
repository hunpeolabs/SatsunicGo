import { mkdirSync, writeFileSync } from "node:fs";
import { beforeEach, expect, test, vi } from "vitest";
vi.mock("firebase-functions/v2/https", async (actual) => ({
  ...(await actual<typeof import("firebase-functions/v2/https")>()),
  onRequest: (_options: unknown, handler: unknown) => handler,
}));
const state = vi.hoisted(() => ({
  rows: {} as Record<string, Array<Record<string, unknown> & { id: string }>>,
  fail: false,
}));
vi.mock("firebase-admin/firestore", async (actual) => {
  const original = await actual<typeof import("firebase-admin/firestore")>();
  return {
    ...original,
    getFirestore: () => ({
      collection: (source: string) => {
        let after = "",
          size = 0;
        const filters: Array<[string, unknown]> = [];
        const query = {
          where(field: string, _operator: string, value: unknown) {
            filters.push([field, value]);
            return query;
          },
          select() {
            return query;
          },
          orderBy() {
            return query;
          },
          startAfter(value: string) {
            after = value;
            return query;
          },
          limit(value: number) {
            size = value;
            return query;
          },
          async get() {
            if (state.fail) throw Error("DEPENDENCY");
            const rows = (state.rows[source] ?? [])
              .filter(
                (row) =>
                  row.id > after &&
                  filters.every(([key, value]) => row[key] === value),
              )
              .sort((a, b) => a.id.localeCompare(b.id))
              .slice(0, size);
            return {
              size: rows.length,
              docs: rows.map((row) => ({
                id: row.id,
                data: () => row,
                get: (key: string) => row[key],
              })),
            };
          },
        };
        return query;
      },
    }),
  };
});
import {
  contentHtml,
  publicPage,
  publicDiscovery,
} from "../../functions/src/public";
import {
  privacyIntro,
  privacySections,
} from "../../packages/domain/privacy-content";
async function invoke(
  path: string,
  query: Record<string, unknown> = {},
  handler = publicPage,
) {
  let code = 200,
    html = "";
  const headers: Record<string, string> = {};
  const response = {
    set(key: string, value: string) {
      headers[key] = value;
      return response;
    },
    type() {
      return response;
    },
    status(value: number) {
      code = value;
      return response;
    },
    send(value: string) {
      html = value;
      return response;
    },
    end() {
      return response;
    },
  };
  await handler(
    { path, query } as Parameters<typeof publicPage>[0],
    response as unknown as Parameters<typeof publicPage>[1],
  );
  return { code, html, headers };
}
function docs(source: string, count: number) {
  return Array.from({ length: count }, (_, n) => ({
    id: `id-${String(n + 1).padStart(3, "0")}`,
    slug: `${source}-${n + 1}`,
    title: `${source} ${n + 1}`,
    body: "Published body",
    status: "published",
  }));
}
beforeEach(() => {
  state.rows = {};
  state.fail = false;
});
test("posts independently paginate both sources, retain cursors after exhaustion, and canonicalize the requested page", async () => {
  state.rows = { posts: docs("legacy", 31), blogPublished: docs("studio", 61) };
  const first = await invoke("/posts");
  expect(first.code).toBe(200);
  expect(first.html).toContain("/posts?after=id-030&amp;studioAfter=id-030");
  expect(first.html).not.toContain("thanh toán toàn bộ");
  const second = await invoke("/posts", {
    after: "id-030",
    studioAfter: "id-030",
    utm_source: "test",
  });
  expect(second.html).toContain(
    'href="https://satsunicgo.web.app/posts?after=id-030&amp;studioAfter=id-030"',
  );
  expect(second.html).toContain("/posts?after=id-031&amp;studioAfter=id-060");
  expect(second.html).not.toContain("legacy 1</a>");
  const last = await invoke("/posts", {
    after: "id-031",
    studioAfter: "id-060",
  });
  expect(last.html).toContain("studio 61</a>");
  expect(last.html).not.toContain("Xem thêm bài viết");
});
test("products preserve the bounded cursor and published-only query; malformed cursors fail closed", async () => {
  state.rows = {
    products: [
      ...docs("product", 31).map((row) => ({ ...row, market: "US" })),
      { ...docs("hidden", 1)[0], id: "id-000", status: "draft" },
    ],
  };
  const first = await invoke("/products");
  expect(first.html).toContain("/products?after=id-030");
  expect(first.html).not.toContain("hidden");
  const last = await invoke("/products", { after: "id-030" });
  expect(last.html).toContain("product 31</a>");
  expect(last.html).not.toContain("Xem thêm sản phẩm");
  for (const query of [
    { after: "../secret" },
    { after: ["a", "b"] },
    { studioAfter: "" },
  ])
    expect((await invoke("/posts", query)).code).toBe(400);
});
test("studio detail precedence and route failures remain explicit", async () => {
  state.rows = {
    posts: [{ ...docs("legacy", 1)[0], slug: "same" }],
    blogPublished: [
      { ...docs("studio", 1)[0], slug: "same", seoDescription: 42 },
    ],
  };
  const detail = await invoke("/posts/same");
  expect(detail.code).toBe(200);
  expect(detail.html).toContain("studio 1");
  expect(detail.html).not.toContain("legacy 1");
  expect((await invoke("/posts/missing")).code).toBe(404);
  expect((await invoke("/toString")).code).toBe(404);
  state.fail = true;
  expect((await invoke("/posts")).code).toBe(503);
});
test("excluded pages return their own noindex metadata, including trailing slash", async () => {
  for (const path of ["/membership", "/support", "/support/"]) {
    const result = await invoke(path);
    expect(result.code).toBe(200);
    expect(result.html).toContain('content="noindex,follow"');
    expect(result.html).not.toContain("application/ld+json");
    expect(result.html).toContain(
      `href="https://satsunicgo.web.app${path.replace(/\/$/, "")}"`,
    );
  }
});
test("raw privacy includes every current rendered section, real links and tables; fallback CSS stays scoped", () => {
  const html = contentHtml("Quyền riêng tư", privacyIntro, "/privacy");
  for (const section of privacySections) {
    expect(html).toContain(section.title);
    expect(html).toContain(`id="${section.id}"`);
  }
  expect(html).toContain('href="/support?topic=data-deletion"');
  expect(html).toContain("<table>");
  expect(html).toContain("chưa phải chính sách chính thức");
  const style = html.match(/<style>(.*?)<\/style>/)?.[1];
  expect(style).not.toMatch(/(?:^|})body\{|(?:^|})h1\{|(?:^|})p\{/);
  expect(html).toContain('class="publicFallback"');
});

test("records a disclosed raw privacy proxy for visual parity review", async () => {
  const result = await invoke("/privacy");
  expect(result.code).toBe(200);
  mkdirSync("output/seo-complete-20261011", { recursive: true });
  writeFileSync(
    "output/seo-complete-20261011/privacy-raw.html",
    result.html
      .replace(/<script type="module"[^>]*><\/script>/g, "")
      .replace(/<link rel="stylesheet"[^>]*>/g, ""),
  );
});

test("sitemap handler recovers from read failures, emits only valid unique published paths, and serves robots without a datastore read", async () => {
  state.fail = true;
  expect((await invoke("/sitemap.xml", {}, publicDiscovery)).code).toBe(503);
  state.fail = false;
  state.rows = {
    products: [
      ...docs("product", 201),
      { ...docs("hidden", 1)[0], id: "id-000", status: "draft" },
    ],
    posts: docs("shared", 1),
    blogPublished: docs("shared", 1),
  };
  const result = await invoke("/sitemap.xml", {}, publicDiscovery);
  expect(result.code).toBe(200);
  expect(result.html).toContain("/products/product-201");
  expect(
    result.html.match(
      /<loc>https:\/\/satsunicgo.web.app\/posts\/shared-1<\/loc>/g,
    ),
  ).toHaveLength(1);
  expect(result.html).not.toContain("hidden");
  state.fail = true;
  expect((await invoke("/robots.txt", {}, publicDiscovery)).html).toContain(
    "Sitemap: https://satsunicgo.web.app/sitemap.xml",
  );
  expect((await invoke("/unknown", {}, publicDiscovery)).code).toBe(404);
});

test.each(["JP", "KR"])(
  "public product pages do not advertise paused %s listings",
  async (market) => {
    state.rows = { products: [{ ...docs("product", 1)[0], market }] };
    const listing = await invoke("/products");
    expect(listing.html).not.toContain("product 1</a>");
    const detail = await invoke("/products/product-1");
    expect(detail.code).toBe(404);
    expect(detail.html).not.toContain('"@type":"Offer"');
  },
);

import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  publicMetadata,
  serializeSchema,
} from "../../packages/domain/public-seo";
import { contentHtml } from "../../functions/src/public";

test.each([
  ["/", "WebSite"],
  ["/products", "CollectionPage"],
  ["/posts", "CollectionPage"],
  ["/fees", "WebPage"],
  ["/privacy", "WebPage"],
  ["/terms", "WebPage"],
  ["/products/example", "Product"],
  ["/posts/example", "Article"],
])("schema follows the visible purpose of %s", (path, type) => {
  const html = contentHtml("Published title", "Published body", path);
  const schema = JSON.parse(
    html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1],
  );
  expect(schema["@type"]).toBe(type);
  expect(html).toContain(`href="https://satsunicgo.web.app${path}"`);
});
test("canonical retains validated collection cursors and strips tracking and fragments and normalizes trailing slash", () => {
  expect(
    publicMetadata("/products/?after=abc&utm_source=test#main").canonical,
  ).toBe("https://satsunicgo.web.app/products?after=abc");
});
test.each([
  "/account/customer",
  "/checkout/payment/private-id",
  "/staff",
  "/cart",
  "/request",
  "/documents/shared",
  "/unknown",
  "/toString",
  "//evil.invalid/path",
])(
  "private/unknown path %s has no canonical, schema or identifiers",
  (path) => {
    const metadata = publicMetadata(path);
    expect(metadata.indexable).toBe(false);
    expect(metadata.canonical).toBeUndefined();
    expect(metadata.schema).toBeUndefined();
    expect(JSON.stringify(metadata)).not.toContain("private-id");
  },
);
test.each(["/membership", "/support", "/products/missing", "/posts/missing"])(
  "excluded or unresolved page %s never claims a loaded product",
  (path) => {
    const metadata = publicMetadata(path);
    expect(metadata.indexable).toBe(false);
    expect(metadata.schema).toBeUndefined();
  },
);
test("blank SEO overrides fall back, published media enters metadata without fabricating stock/ratings", () => {
  const metadata = publicMetadata("/products/example", {
    title: "Example",
    body: "Published body",
    seoTitle: "  ",
    seoDescription: " ",
    mediaId: "published-image",
    listedPrice: 120000,
  });
  expect(metadata.title).toBe("Example · SatsunicGo");
  expect(metadata.description).toBe("Published body");
  expect(metadata.image).toBe(
    "https://satsunicgo.web.app/media/published-image",
  );
  expect(metadata.schema?.image).toBe(metadata.image);
  expect(metadata.schema?.offers).toMatchObject({
    price: 120000,
    priceCurrency: "VND",
  });
  expect(JSON.stringify(metadata.schema)).not.toMatch(
    /availability|rating|review/,
  );
  for (const price of [undefined, 0, -1, NaN, Infinity, 1.5]) {
    expect(
      publicMetadata("/products/example", {
        title: "Example",
        body: "Body",
        listedPrice: price,
        mediaId: "../secret",
      }).schema?.offers,
    ).toBeUndefined();
  }
});
test("JSON-LD cannot terminate its script element", () => {
  expect(
    serializeSchema({ name: "</script><script>attack</script>" }),
  ).not.toContain("<");
});
test("unknown server helper paths are excluded without an empty canonical", () => {
  const html = contentHtml("Unknown", "Unknown body", "/unknown");
  expect(html).toContain('content="noindex,follow"');
  expect(html).not.toContain('rel="canonical"');
  expect(html).not.toContain("application/ld+json");
});
test("homepage SPA metadata matches bootstrap title and description; payment fallback is current", () => {
  const source = readFileSync("index.html", "utf8");
  expect(source).toContain(`<title>${publicMetadata("/").title}</title>`);
  expect(source).toContain(publicMetadata("/").description);
  // Homepage is separate from the generated noindex fallback shell.
  expect(source).toContain('rel="canonical"');
  expect(
    JSON.parse(readFileSync("firebase.json", "utf8")).hosting.rewrites.at(-1)
      .destination,
  ).toBe("/shell.html");
  const generator = readFileSync("scripts/public-assets.mjs", "utf8");
  expect(generator).not.toContain("thanh toán thành hai đợt");
  expect(generator).toContain("thanh toán toàn bộ số tiền hiển thị");
  expect(generator).toContain(
    "thay đổi sản phẩm hoặc chi phí cần bạn đồng ý trước",
  );
});

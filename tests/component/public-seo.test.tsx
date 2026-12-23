import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Routes, Route, useNavigate } from "react-router-dom";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
const feeds = vi.hoisted(
  () =>
    [] as Array<{
      next: (value: unknown) => void;
      fail: () => void;
      stop: ReturnType<typeof vi.fn>;
    }>,
);
vi.mock("../../src/shared/firebase", () => ({ db: {}, betaRelease: false }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  onSnapshot: (
    _q: unknown,
    next: (value: unknown) => void,
    fail: () => void,
  ) => {
    const stop = vi.fn();
    feeds.push({ next, fail, stop });
    return stop;
  },
}));
vi.mock("../../src/shared/public-content", () => ({
  usePublicContent: () => ({ rows: [], loading: false }),
}));
vi.mock("../../src/features/content/ProductDetail", () => ({
  ProductDetails: () => null,
}));
vi.mock("../../src/features/content/ProductsCatalog", () => ({
  ProductsCatalog: () => null,
}));
import { ContentDetail } from "../../src/features/content/Content";
import { PublicHeadProvider } from "../../src/shared/public-head";
let root: Root, host: HTMLDivElement, navigate: ReturnType<typeof useNavigate>;
function Harness() {
  navigate = useNavigate();
  return (
    <PublicHeadProvider>
      <Routes>
        <Route
          path="/products/:slug"
          element={<ContentDetail kind="products" />}
        />
        <Route path="/posts/:slug" element={<ContentDetail kind="posts" />} />
        <Route path="*" element={<div />} />
      </Routes>
    </PublicHeadProvider>
  );
}
const fixture = {
  title: "Published fixture",
  body: "Public body",
  slug: "same-slug",
  status: "published",
  market: "US",
  version: 1,
  orderable: true,
  listedPrice: 120000,
  termsVersion: "v1",
};
const emit = async (index: number, data: unknown = fixture) =>
  act(async () =>
    feeds[index].next({
      docs: data ? [{ id: "fixture", data: () => data }] : [],
    }),
  );
const go = async (path: string) => act(async () => navigate(path));
const schema = () =>
  JSON.parse(
    document.querySelector('script[type="application/ld+json"]')?.textContent ||
      "null",
  );
const canonical = () =>
  document.querySelector('link[rel="canonical"]')?.getAttribute("href");
const render = async (path = "/products/same-slug") =>
  act(async () =>
    root.render(
      <React.StrictMode>
        <MemoryRouter initialEntries={[path]}>
          <Harness />
        </MemoryRouter>
      </React.StrictMode>,
    ),
  );
beforeEach(() => {
  feeds.length = 0;
  document.head.innerHTML =
    '<meta name="description" content="STALE"><link rel="canonical" href="https://old.invalid"><script type="application/ld+json">{"@type":"Product"}</script>';
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
test("StrictMode loading → published → collection → private has one current head and releases listeners", async () => {
  await render();
  expect(schema()).toBeNull();
  expect(
    document.querySelector('meta[name="robots"]')?.getAttribute("content"),
  ).toBe("noindex,follow");
  await emit(feeds.length - 1);
  expect(schema()["@type"]).toBe("Product");
  expect(schema().offers.price).toBe(120000);
  expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  await go("/posts");
  expect(schema()["@type"]).toBe("CollectionPage");
  expect(canonical()).toBe("https://satsunicgo.web.app/posts");
  expect(feeds.every((f) => f.stop.mock.calls.length === 1)).toBe(true);
  await go("/checkout/payment/private-id");
  expect(schema()).toBeNull();
  expect(canonical()).toBeUndefined();
  expect(document.head.innerHTML).not.toContain("private-id");
});
test("same slug across product/post and late cancelled feed cannot reuse the old entity", async () => {
  await render();
  const previous = feeds.length - 1;
  await emit(previous);
  await go("/posts/same-slug");
  expect(schema()).toBeNull();
  await emit(previous, { ...fixture, title: "LATE_PRODUCT" });
  expect(document.title).not.toContain("LATE_PRODUCT");
  await emit(feeds.length - 2, null);
  await emit(feeds.length - 1, { ...fixture, title: "Published article" });
  expect(schema()["@type"]).toBe("Article");
  expect(schema().headline).toBe("Published article");
  expect(schema().offers).toBeUndefined();
});
test("trailing slash, subscription error and retry navigation never retain Offer", async () => {
  await render("/products/same-slug/");
  await emit(feeds.length - 1);
  expect(canonical()).toBe("https://satsunicgo.web.app/products/same-slug");
  expect(schema().offers).toBeTruthy();
  await act(async () => feeds.at(-1)!.fail());
  expect(schema()).toBeNull();
  await go("/products/other-slug");
  await emit(feeds.length - 1, {
    ...fixture,
    slug: "other-slug",
    orderable: false,
  });
  expect(schema()["@type"]).toBe("Product");
  expect(schema().offers).toBeUndefined();
});
test("empty and invalid route discard bootstrap Product schema", async () => {
  await render();
  await emit(feeds.length - 1, null);
  expect(schema()).toBeNull();
  await go("/products/x");
  expect(schema()).toBeNull();
  expect(canonical()).toBeUndefined();
});
test("matching server-rendered Product remains indexable during the first client read, then missing data clears it", async () => {
  document.head.innerHTML =
    '<title>SSR fixture · SatsunicGo</title><link rel="canonical" href="https://satsunicgo.web.app/products/same-slug"><script type="application/ld+json">{"@type":"Product","name":"SSR fixture","url":"https://satsunicgo.web.app/products/same-slug"}</script>';
  await render();
  expect(schema().name).toBe("SSR fixture");
  expect(
    document.querySelector('meta[name="robots"]')?.getAttribute("content"),
  ).toBe("index,follow");
  await emit(feeds.length - 1, null);
  expect(schema()).toBeNull();
  expect(
    document.querySelector('meta[name="robots"]')?.getAttribute("content"),
  ).toBe("noindex,follow");
});

test("collection cursor navigation keeps page-specific canonical and discards tracking/private query values", async () => {
  await render(
    "/posts?after=legacy-30&studioAfter=studio-30&utm_source=campaign",
  );
  expect(canonical()).toBe(
    "https://satsunicgo.web.app/posts?after=legacy-30&studioAfter=studio-30",
  );
  expect(schema().url).toBe(canonical());
  await go("/posts?after=legacy-60&studioAfter=studio-60");
  expect(canonical()).toBe(
    "https://satsunicgo.web.app/posts?after=legacy-60&studioAfter=studio-60",
  );
  await go("/posts?after=a&after=b&studioAfter=../private-id");
  expect(canonical()).toBe("https://satsunicgo.web.app/posts");
  await go("/account/profile?after=private-id");
  expect(canonical()).toBeUndefined();
  expect(document.head.innerHTML).not.toContain("private-id");
});

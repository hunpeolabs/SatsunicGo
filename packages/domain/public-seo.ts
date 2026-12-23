import { publicCopy } from "./public-content";

export const publicOrigin = "https://satsunicgo.web.app";
export const homeTitle = "SatsunicGo · Mua hộ từ Mỹ";
export const homeDescription =
  "Chọn sản phẩm niêm yết hoặc gửi yêu cầu mua hộ hàng Mỹ. Xem biểu phí và theo dõi đơn hàng.";
export type PublicMetadata = {
  title: string;
  description: string;
  canonical?: string;
  image?: string;
  article: boolean;
  indexable: boolean;
  schema?: Record<string, unknown>;
};
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
export function publicPageCursors(path: string) {
  const query = new URLSearchParams(path.split("?")[1]?.split("#")[0] ?? "");
  const out = new URLSearchParams();
  const pathname = path.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (!["/products", "/posts"].includes(pathname)) return out;
  for (const key of pathname === "/posts"
    ? ["after", "studioAfter"]
    : ["after"]) {
    const values = query.getAll(key);
    if (values.length === 1 && /^[a-zA-Z0-9-]{1,80}$/.test(values[0]))
      out.set(key, values[0]);
  }
  return out;
}
export function publicMetadata(
  path: string,
  content?: {
    title: string;
    body: string;
    seoTitle?: string;
    seoDescription?: string;
    mediaId?: string;
    listedPrice?: number;
  },
  origin = publicOrigin,
): PublicMetadata {
  const pathname = path.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const detail =
    /^\/(products\/[a-z0-9-]{2,100}|posts\/[a-z0-9-]{1,100})$/.test(pathname)
      ? [pathname, pathname.split("/")[1]]
      : null;
  const copy = Object.hasOwn(publicCopy, pathname.slice(1))
    ? publicCopy[pathname.slice(1)]
    : undefined;
  const collection = ["/products", "/posts"].includes(pathname);
  const publicPage = pathname === "/" || collection || !!copy || !!detail;
  const indexable =
    publicPage &&
    !["/membership", "/support"].includes(pathname) &&
    (!detail || !!content);
  const title =
    text(content?.seoTitle) ||
    text(content?.title) ||
    (pathname === "/"
      ? homeTitle
      : collection
        ? pathname === "/products"
          ? "Sản phẩm"
          : "Bài viết"
        : copy?.[0] || "SatsunicGo");
  const description = (
    text(content?.seoDescription) ||
    text(content?.body) ||
    (pathname === "/"
      ? homeDescription
      : collection
        ? pathname === "/products"
          ? publicCopy.fees[1]
          : "Bài viết đã xuất bản của SatsunicGo."
        : copy?.[1]) ||
    ""
  ).slice(0, 160);
  // Retain only validated collection cursors; tracking and private identifiers never enter canonical URLs.
  const cursors = publicPageCursors(path).toString();
  const canonical = publicPage
    ? new URL(pathname + (cursors ? `?${cursors}` : ""), new URL(origin).origin)
        .href
    : undefined;
  const image =
    typeof content?.mediaId === "string" &&
    /^[a-zA-Z0-9-]{1,80}$/.test(content.mediaId)
      ? new URL(`/media/${content.mediaId}`, new URL(origin).origin).href
      : undefined;
  const article = detail?.[1] === "posts" && !!content;
  const type =
    detail && content
      ? article
        ? "Article"
        : "Product"
      : collection
        ? "CollectionPage"
        : pathname === "/"
          ? "WebSite"
          : "WebPage";
  const schema = indexable
    ? {
        "@context": "https://schema.org",
        "@type": type,
        "@id": `${canonical}#${type === "Product" ? "product" : type === "WebSite" ? "website" : "page"}`,
        ...(article
          ? { headline: content!.title }
          : { name: content?.title || title }),
        description,
        url: canonical,
        inLanguage: "vi",
        ...(image ? { image } : {}),
        ...(type === "Product" &&
        Number.isSafeInteger(content?.listedPrice) &&
        content!.listedPrice! > 0
          ? {
              offers: {
                "@type": "Offer",
                price: content!.listedPrice,
                priceCurrency: "VND",
                url: canonical,
              },
            }
          : {}),
      }
    : undefined;
  return {
    title: title.includes("SatsunicGo") ? title : `${title} · SatsunicGo`,
    description,
    canonical,
    image,
    article,
    indexable,
    schema,
  };
}

export function serializeSchema(schema: Record<string, unknown>) {
  return JSON.stringify(schema).replaceAll("<", "\\u003c");
}

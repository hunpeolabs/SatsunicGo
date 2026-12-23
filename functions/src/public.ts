import { isPurchaseMarketActive } from "../../packages/domain/service-availability";
import * as logger from "firebase-functions/logger";
import { publicDiscoveryCache } from "./public-discovery";
import { privacyHtml } from "./public-privacy";
import {
  publicMetadata,
  serializeSchema,
} from "../../packages/domain/public-seo";
import { readPublicShippingRates } from "./shipping-rates";
import { bodyText } from "../../packages/domain/blog-studio";
import { richContentHtml } from "../../packages/domain/rich-content-html";
import { FieldPath } from "firebase-admin/firestore";
import { catalogProductSchema } from "../../packages/domain/catalog-checkout";
import { publicCopy } from "../../packages/domain/public-content";
import { onRequest } from "firebase-functions/v2/https";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getFirestore } from "firebase-admin/firestore";
function pageAssets(): { entry: string; css: string[]; csp: string } | null {
  for (const path of [
    "generated/public-assets.json",
    "functions/generated/public-assets.json",
  ]) {
    try {
      const asset = JSON.parse(
        readFileSync(resolve(process.cwd(), path), "utf8"),
      );
      if (
        !/^\/assets\/[a-zA-Z0-9._-]+\.js$/.test(asset.entry) ||
        !Array.isArray(asset.css) ||
        !asset.css.every((p: string) =>
          /^\/assets\/[a-zA-Z0-9._-]+\.css$/.test(p),
        ) ||
        typeof asset.csp !== "string"
      )
        continue;
      return asset;
    } catch {
      /* A pre-build source test may have no generated asset manifest. */
    }
  }
  return null;
}
export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}
export function contentHtml(
  title: string,
  body: string,
  path: string,
  media?: { id: string; alt: string },
  seo?: { title?: string; description?: string },
  listedPrice?: number,
  richBody?: unknown,
) {
  const assets = pageAssets();
  const boot = assets
    ? `<script type="module" src="${assets.entry}"></script>`
    : "";
  const styles =
    assets?.css
      .map((path) => `<link rel="stylesheet" href="${path}">`)
      .join("") ?? "";
  const metadata = publicMetadata(
    path,
    {
      title,
      body,
      seoTitle: seo?.title,
      seoDescription: seo?.description,
      mediaId: media?.id,
      listedPrice,
    },
    process.env.PUBLIC_ORIGIN,
  );
  const t = escapeHtml(title),
    metaTitle = escapeHtml(metadata.title),
    description = escapeHtml(metadata.description),
    safePath = escapeHtml(metadata.canonical ?? "");
  const image =
    metadata.image && media
      ? `<img src="/media/${media.id}" alt="${escapeHtml(media.alt)}" loading="lazy" style="max-width:100%;height:auto">`
      : "";
  const jsonLd = metadata.schema
    ? `<script type="application/ld+json">${serializeSchema(metadata.schema)}</script>`
    : "";
  return `<!doctype html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><title>${metaTitle}</title><meta name="description" content="${description}"><meta property="og:title" content="${metaTitle}"><meta property="og:description" content="${description}"><meta property="og:type" content="${metadata.article ? "article" : "website"}">${metadata.canonical ? `<meta property="og:url" content="${safePath}"><link rel="canonical" href="${safePath}">` : ""}<meta name="robots" content="${metadata.indexable ? "index,follow" : "noindex,follow"}"><meta name="twitter:card" content="${metadata.image ? "summary_large_image" : "summary"}">${metadata.image ? `<meta property="og:image" content="${escapeHtml(metadata.image)}"><meta name="twitter:image" content="${escapeHtml(metadata.image)}">` : ""}${jsonLd}${styles}${boot}<style>.publicFallback{font:17px/1.8 Arial,sans-serif;color:#111c35;max-width:900px;padding:32px;margin:auto;box-sizing:border-box}.publicFallback a{color:#163cff}.publicFallback header{padding-bottom:32px;border-bottom:1px solid #e2e6ef}.publicFallback h1{font-size:42px;line-height:1.2;font-weight:600}.publicFallback p{white-space:pre-wrap;overflow-wrap:anywhere}.publicFallback table{width:100%;border-collapse:collapse}.publicFallback td,.publicFallback th{text-align:left;padding:8px;vertical-align:top;overflow-wrap:anywhere}</style></head><body><div id="root"><div class="publicFallback"><header><a href="/">SatsunicGo</a> · <a href="/products">Sản phẩm</a> · <a href="/posts">Bài viết</a></header><main><h1>${t}</h1>${image}${
    path.split("?")[0] === "/privacy"
      ? privacyHtml(escapeHtml)
      : richBody
        ? richContentHtml(richBody)
        : body
            .split("\n\n")
            .map((p) => `<p>${escapeHtml(p)}</p>`)
            .join("")
  }<a href="/request">${path === "/restricted" ? "Nhờ kiểm tra sản phẩm" : "Gửi yêu cầu mua hộ"}</a></main><footer><a href="/privacy">Quyền riêng tư</a></footer></div></div></body></html>`;
}
export const publicPage = onRequest(
  { region: "asia-southeast1", maxInstances: 3, concurrency: 30 },
  async (req, res) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store");
    res.set(
      "Content-Security-Policy",
      pageAssets()?.csp ??
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    );
    if (req.path.replace(/\/+$/, "") === "/fees") {
      try {
        const { config } = await readPublicShippingRates();
        const html = contentHtml(
          "Biểu phí vận chuyển",
          config ? config.sourceLabel : "Biểu phí hiện chưa được mở.",
          req.path,
        );
        const rows =
          config?.rows
            .map((row) => {
              const price =
                row.pricing === "quote" || row.amountMinor === null
                  ? "Cần báo giá"
                  : new Intl.NumberFormat("vi-VN", {
                      style: "currency",
                      currency: row.currency,
                    }).format(
                      row.currency === "USD"
                        ? row.amountMinor / 100
                        : row.amountMinor,
                    ) + (row.pricing === "per_kg" ? " / kg" : " / mốc cân");
              const weight =
                row.minGrams === row.maxGrams
                  ? `${row.minGrams / 1000} kg`
                  : `${row.minGrams / 1000}–${row.maxGrams === null ? "∞" : row.maxGrams / 1000} kg`;
              return `<tr><td>${row.direction === "VN_US" ? "Việt Nam → Mỹ" : "Mỹ → Việt Nam"}</td><td>${escapeHtml(row.label)}</td><td>${escapeHtml(weight)}</td><td>${escapeHtml(price)}</td><td>${escapeHtml(row.clearance)}</td></tr>`;
            })
            .join("") ?? "";
        res
          .type("html")
          .send(
            html.replace(
              "</main>",
              `${config ? `<div style="overflow:auto"><table><caption>Cước theo chiều gửi và loại hàng; phụ phí tính riêng</caption><thead><tr><th>Chiều gửi</th><th>Loại hàng / dịch vụ</th><th>Khối lượng</th><th>Cước</th><th>Phí thông quan</th></tr></thead><tbody>${rows}</tbody></table></div><ul>${config.conditions.map((condition) => `<li>${escapeHtml(condition)}</li>`).join("")}</ul>` : ""}</main>`,
            ),
          );
      } catch {
        res.status(503).send("Chưa tải được biểu phí. Thử lại sau.");
      }
      return;
    }
    const copyKey = req.path.replace(/^\//, "").replace(/\/+$/, "");
    const copy = Object.hasOwn(publicCopy, copyKey)
      ? publicCopy[copyKey]
      : undefined;
    if (copy) {
      res.type("html").send(contentHtml(copy[0], copy[1], `/${copyKey}`));
      return;
    }
    const match = req.path.match(
      /^\/(products|posts)(?:\/([a-z0-9-]{1,100}))?\/?$/,
    );
    if (!match) {
      res.status(404).send("Không tìm thấy trang.");
      return;
    }
    try {
      const db = getFirestore(),
        kind = match[1],
        slug = match[2];
      let q = db.collection(kind).where("status", "==", "published");
      if (kind === "products" && slug && slug.length < 2) {
        res.status(404).send("Không tìm thấy trang.");
        return;
      }
      if (slug) q = q.where("slug", "==", slug);
      const after =
        typeof req.query.after === "string" ? req.query.after : undefined;
      const studioAfter =
        typeof req.query.studioAfter === "string"
          ? req.query.studioAfter
          : undefined;
      if (
        ["after", "studioAfter"].some(
          (key) =>
            req.query[key] !== undefined &&
            (typeof req.query[key] !== "string" ||
              !/^[a-zA-Z0-9-]{1,80}$/.test(req.query[key] as string)),
        )
      ) {
        res.status(400).send("Trang không hợp lệ.");
        return;
      }
      if (!slug) {
        q = q.orderBy(FieldPath.documentId());
        if (after) q = q.startAfter(after);
      }
      const legacyDocs = await q.limit(slug ? 1 : 30).get();
      let studioQuery = db
        .collection("blogPublished")
        .where("status", "==", "published");
      if (slug) studioQuery = studioQuery.where("slug", "==", slug);
      else {
        studioQuery = studioQuery.orderBy(FieldPath.documentId());
        if (studioAfter) studioQuery = studioQuery.startAfter(studioAfter);
      }
      const studioDocs =
        kind === "posts" ? await studioQuery.limit(slug ? 1 : 30).get() : null;
      const combined = [
        ...(studioDocs?.docs ?? []),
        ...legacyDocs.docs.filter(
          (d) =>
            !studioDocs?.docs.some(
              (post) => post.get("slug") === d.get("slug"),
            ),
        ),
      ];
      const docs = { docs: combined, size: combined.length };
      if (
        slug &&
        (!docs.size ||
          (kind === "products" &&
            !isPurchaseMarketActive(docs.docs[0].data().market)))
      ) {
        res.status(404).send("Không tìm thấy trang.");
        return;
      }
      if (slug) {
        const d = docs.docs[0].data();
        res.type("html").send(
          contentHtml(
            d.title,
            [
              typeof d.body === "string" ? d.body : bodyText(d.body),
              ...(kind === "products"
                ? [
                    Boolean(d.weightLb) && catalogProductSchema.safeParse(d).success
                      ? `Giá sản phẩm: ${Number(d.listedPrice).toLocaleString("vi-VN")} ₫ / sản phẩm. Phí mua hộ và vận chuyển tính theo đơn.`
                      : "Sản phẩm này chưa mở đặt mua.",
                  ]
                : []),
              ...[
                ["Nguồn gốc", d.origin],
                ["Chức năng và công dụng", d.functions],
                ["Cách dùng", d.usage],
              ]
                .filter(([, text]) => text)
                .map(([heading, text]) => `${heading}:\n${text}`),
            ].join("\n\n"),
            req.path,
            d.mediaId
              ? { id: d.mediaId, alt: d.mediaAlt ?? "Ảnh minh họa nội dung" }
              : undefined,
            {
              title: d.seoTitle,
              description:
                (typeof d.seoDescription === "string"
                  ? d.seoDescription.trim()
                  : "") ||
                (typeof d.body === "string" ? d.body : bodyText(d.body)),
            },
            kind === "products" && Boolean(d.weightLb) && catalogProductSchema.safeParse(d).success
              ? d.listedPrice
              : undefined,
            kind === "posts" && typeof d.body === "object" ? d.body : undefined,
          ),
        );
        return;
      }
      const title = kind === "products" ? "Sản phẩm" : "Bài viết";
      const legacy = docs.docs.map((d) => ({
        ...d.data(),
        id: d.id,
        title: String(d.data().title),
        slug: String(d.data().slug ?? ""),
        body:
          typeof d.data().body === "string"
            ? String(d.data().body)
            : String(d.data().content ?? ""),
        featured: d.data().featured as boolean | undefined,
      }));
      const rows =
        kind === "products"
          ? legacy.filter((row) =>
              isPurchaseMarketActive((row as { market?: unknown }).market),
            )
          : legacy;
      const html = contentHtml(
        title,
        rows.length
          ? kind === "posts"
            ? "Bài viết đã xuất bản của SatsunicGo."
            : "Sản phẩm có giá niêm yết: chọn và thanh toán toàn bộ để nhân viên mua hộ. Hàng ngoài danh mục: nhập sản phẩm và giá tham khảo, kiểm tra giỏ và thanh toán toàn bộ số tiền hiển thị; nhân viên mua hộ sau khi tiền được xác nhận. Thay đổi sản phẩm hoặc chi phí cần khách hàng đồng ý trước."
          : "Chưa có nội dung đã xuất bản.",
        req.path +
          (() => {
            const params = new URLSearchParams();
            if (after) params.set("after", after);
            if (kind === "posts" && studioAfter)
              params.set("studioAfter", studioAfter);
            return params.size ? `?${params}` : "";
          })(),
      ).replace(
        "</main>",
        rows
          .map(
            (d) =>
              `<article><h2><a href="/${kind}/${escapeHtml(d.slug)}">${escapeHtml(d.title)}</a></h2><p>${escapeHtml(String(d.body).slice(0, 200))}</p></article>`,
          )
          .join("") +
          (legacyDocs.size === 30 || studioDocs?.size === 30
            ? (() => {
                const next = new URLSearchParams();
                const legacyCursor = legacyDocs.docs.at(-1)?.id ?? after;
                const studioCursor = studioDocs?.docs.at(-1)?.id ?? studioAfter;
                if (legacyCursor) next.set("after", legacyCursor);
                if (kind === "posts" && studioCursor)
                  next.set("studioAfter", studioCursor);
                return `<a href="/${kind}?${escapeHtml(next.toString())}">${kind === "products" ? "Xem thêm sản phẩm" : "Xem thêm bài viết"}</a>`;
              })()
            : "") +
          "</main>",
      );
      res.type("html").send(html);
    } catch {
      res.status(503).send("Chưa tải được nội dung. Thử lại sau.");
    }
  },
);
const readDiscovery = publicDiscoveryCache();
export const publicDiscovery = onRequest(
  { region: "asia-southeast1", maxInstances: 2, concurrency: 20 },
  async (req, res) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store");
    const origin = process.env.PUBLIC_ORIGIN ?? "https://satsunicgo.web.app";
    if (req.path === "/robots.txt") {
      res
        .type("text")
        .send(
          `User-agent: *\nAllow: /\nDisallow: /account\nDisallow: /staff\nDisallow: /request\nSitemap: ${origin}/sitemap.xml\n`,
        );
      return;
    }
    if (req.path !== "/sitemap.xml") {
      res.status(404).end();
      return;
    }
    try {
      const db = getFirestore();
      const urls = await readDiscovery(async (source, after, size) => {
        let query = db
          .collection(source)
          .where("status", "==", "published")
          .orderBy(FieldPath.documentId())
          .select("slug");
        if (after) query = query.startAfter(after);
        const snapshot = await query.limit(size).get();
        return snapshot.docs.map((doc) => ({
          id: doc.id,
          slug: doc.get("slug"),
        }));
      });
      res
        .type("application/xml")
        .send(
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((path) => `<url><loc>${escapeHtml(new URL(path, origin).href)}</loc></url>`).join("")}</urlset>`,
        );
    } catch (error) {
      const code =
        error instanceof Error &&
        ["DISCOVERY_CAPACITY_EXCEEDED", "DISCOVERY_CURSOR_STALLED"].includes(
          error.message,
        )
          ? error.message
          : "DISCOVERY_DEPENDENCY_FAILED";
      logger.warn("public_discovery_failed", { code });
      res.status(503).end();
    }
  },
);

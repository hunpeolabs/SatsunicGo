import {
  isPurchaseMarketActive,
  purchaseUnavailableMessage,
} from "../../../packages/domain/service-availability";
import { useLocation } from "react-router-dom";
import {
  analyticsNavigation,
  productRouteMatches,
  trackProduct,
} from "../../shared/analytics";
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import type { ContentRow } from "../../shared/public-content";
import { catalogProductSchema } from "../../../packages/domain/catalog-checkout";
import {
  productSourceUrl,
  usageLines,
} from "../../../packages/domain/product-information";
import { ProductReviews } from "./ProductReviews";
import "./product-detail080.css";
import { AddToCart } from "../cart/AddToCart";
export function ProductDetails({ row }: { row: ContentRow }) {
  const location = useLocation();
  const currentProduct = productRouteMatches(location.pathname, row.slug);
  useEffect(() => {
    if (!currentProduct) return;
    trackProduct(
      row.id,
      "product_view",
      analyticsNavigation(location) + ":" + row.id,
    );
  }, [row.id, currentProduct, location]);
  const images = [
    ...new Set(
      [
        row.mediaId,
        ...(Array.isArray(row.galleryMediaIds) ? row.galleryMediaIds : []),
      ].filter(
        (id): id is string =>
          typeof id === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(id),
      ),
    ),
  ];
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState(false);
  const imageId = images[selected] ?? images[0];
  useEffect(() => setSelected(0), [row.id]);
  useEffect(
    () => setSelected((old) => Math.min(old, Math.max(0, images.length - 1))),
    [images.length],
  );
  useEffect(() => setFailed(false), [imageId]);
  const source = (
    { US: "Mỹ", JP: "Nhật Bản", KR: "Hàn Quốc" } as Record<string, string>
  )[row.market ?? ""];
  const active = isPurchaseMarketActive(row.market);
  const orderable =
    active &&
    Boolean(row.weightLb) &&
    catalogProductSchema.safeParse(row).success;
  const url = row.sourceUrl || row.referenceUrl;
  const safeUrl =
    url && productSourceUrl.safeParse(url).success ? url : undefined;
  const requestQuery = new URLSearchParams({ name: row.title.slice(0, 200) });
  if (safeUrl) requestQuery.set("url", safeUrl);
  if (["US", "JP", "KR"].includes(row.market ?? ""))
    requestQuery.set("market", row.market!);
  const steps = usageLines(row);
  const hasDetails = Boolean(
    row.body.trim() ||
    row.origin?.trim() ||
    row.functions?.trim() ||
    row.ingredients?.trim(),
  );
  const brandPrefix = row.brand?.trim();
  const displayTitle =
    brandPrefix &&
    row.title
      .toLocaleLowerCase("vi")
      .startsWith(`${brandPrefix.toLocaleLowerCase("vi")} `)
      ? row.title.slice(brandPrefix.length).trim() || row.title
      : row.title;
  return (
    <article
      className="sgProductDetail"
      data-analytics-product={row.id}
      data-analytics-product-view={currentProduct ? row.id : undefined}
      data-analytics-product-slug={row.slug}
    >
      <div className="sgProductHero">
        <div className="sgProductGallery">
          <div className="sgProductImage">
            {imageId && !failed ? (
              <img
                src={`/media/${imageId}`}
                alt={
                  selected === 0
                    ? row.mediaAlt || row.title
                    : `${row.title} – ảnh ${selected + 1}`
                }
                onError={() => setFailed(true)}
                decoding="async"
              />
            ) : (
              <span className="sgProductImageMissing">
                {failed ? "Chưa tải được ảnh" : "Chưa có ảnh"}
              </span>
            )}
            {images.length > 1 && (
              <div className="sgGalleryControls">
                <button
                  type="button"
                  aria-label="Ảnh trước"
                  onClick={() =>
                    setSelected((selected + images.length - 1) % images.length)
                  }
                >
                  ‹
                </button>
                <span aria-live="polite">
                  {selected + 1} / {images.length}
                </span>
                <button
                  type="button"
                  aria-label="Ảnh tiếp theo"
                  onClick={() => setSelected((selected + 1) % images.length)}
                >
                  ›
                </button>
              </div>
            )}
          </div>
          {images.length > 1 && (
            <div className="sgGalleryThumbs" aria-label="Ảnh sản phẩm">
              {images.map((id, index) => (
                <button
                  type="button"
                  key={id}
                  aria-label={`Xem ảnh ${index + 1}`}
                  aria-pressed={index === selected}
                  onClick={() => setSelected(index)}
                >
                  <img src={`/media/${id}?w=320`} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="sgProductOverview">
          {row.brand && <p className="sgProductBrand">{row.brand}</p>}
          <h1 aria-label={row.title}>{displayTitle}</h1>
          {row.productSummary && (
            <p className="sgProductLead">{row.productSummary}</p>
          )}
          <dl className="sgProductFacts">
            <div>
              <dt>Xuất xứ</dt>
              <dd>{row.manufacturingOrigin || "Chưa xác minh"}</dd>
            </div>
            <div>
              <dt>Cân nặng / sản phẩm</dt>
              <dd>
                {row.weightLb
                  ? `${row.weightLb.toLocaleString("vi-VN")} lb`
                  : "Chưa cập nhật"}
              </dd>
            </div>
            {source && (
              <div>
                <dt>Quốc gia mua hàng</dt>
                <dd>{source}</dd>
              </div>
            )}
            <div>
              <dt>Nơi dự kiến mua</dt>
              <dd>{row.retailer || "Chưa xác minh"}</dd>
            </div>
            {row.variants && (
              <div>
                <dt>Quy cách</dt>
                <dd>{row.variants}</dd>
              </div>
            )}
          </dl>
          {safeUrl && (
            <a
              className="sgProductSource"
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Nguồn sản phẩm ↗
            </a>
          )}
          <div className="sgProductPurchase">
            {!active ? (
              <p role="status">
                {purchaseUnavailableMessage}{" "}
                <Link to="/products">Xem sản phẩm từ Mỹ</Link>
              </p>
            ) : orderable ? (
              <>
                <p className="sgProductPrice">
                  {row.listedPrice!.toLocaleString("vi-VN")} ₫{" "}
                  <small>/ sản phẩm</small>
                </p>
                <AddToCart key={row.id} product={row} buyNow />
                <p className="sgProductHint">
                  Phí mua hộ theo đơn và vận chuyển theo cân nặng được cộng vào
                  giỏ hàng.
                </p>
              </>
            ) : (
              <>
                <p className="sgProductPrice">Chờ báo giá</p>
                <Link
                  className="primary"
                  to={`/request?${requestQuery.toString()}`}
                >
                  Yêu cầu mua hộ
                </Link>
                <p className="sgProductHint">
                  Thêm món và giá bạn đã tìm hiểu vào giỏ để thanh toán toàn bộ.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
      {(hasDetails || steps.length > 0) && (
        <div className="sgProductInformation">
          {hasDetails && (
            <section>
              <h2>Chi tiết sản phẩm</h2>
              {row.origin && <p className="sgProductBody">{row.origin}</p>}
              <div className="sgProductBody">
                {row.body
                  .split(/\n\n/)
                  .filter(Boolean)
                  .map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
              </div>
              {row.ingredients && (
                <>
                  <h3>Thành phần</h3>
                  <p className="sgProductBody">{row.ingredients}</p>
                </>
              )}
              {row.functions && (
                <>
                  <h3>Công dụng</h3>
                  <p className="sgProductBody">{row.functions}</p>
                </>
              )}
            </section>
          )}
          {steps.length > 0 && (
            <section>
              <h2>Hướng dẫn sử dụng</h2>
              <ul className="sgProductUsage">
                {steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      <ProductReviews key={row.id} productId={row.id} />
    </article>
  );
}

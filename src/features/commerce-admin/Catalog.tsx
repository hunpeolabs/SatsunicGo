import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from "firebase/firestore";
import { db } from "../../shared/firebase";
import type { ContentRow } from "../../shared/public-content";
export function Catalog({
  canEdit,
  canManageStock,
  canReadStock,
}: {
  canEdit: boolean;
  canManageStock: boolean;
  canReadStock: boolean;
}) {
  const [params, setParams] = useSearchParams(),
    selected = params.get("product"),
    [rows, setRows] = useState<ContentRow[] | null>(null),
    [error, setError] = useState(""),
    [after, setAfter] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [next, setNext] = useState<string | undefined>(),
    [filter, setFilter] = useState(""),
    [category, setCategory] = useState(""),
    [sort, setSort] = useState("name"),
    [view, setView] = useState<"table" | "grid">("table"),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setRows(null);
    setError("");
    async function load() {
      if (!db) throw Error("Chưa kết nối danh mục.");
      if (selected) {
        const snapshot = await getDoc(doc(db, "products", selected));
        return {
          rows: snapshot.exists()
            ? [{ ...snapshot.data(), id: snapshot.id } as ContentRow]
            : [],
          next: undefined,
        };
      }
      const base = collection(db, "products"),
        result = await getDocs(
          query(
            base,
            where("status", "==", "published"),
            orderBy(documentId()),
            ...(after ? [startAfter(after)] : []),
            limit(31),
          ),
        );
      const docs = result.docs.slice(0, 30);
      return {
        rows: docs.map(
          (snapshot) => ({ ...snapshot.data(), id: snapshot.id }) as ContentRow,
        ),
        next: result.size > 30 ? docs.at(-1)?.id : undefined,
      };
    }
    void load().then(
      (result) => {
        if (active) {
          setRows(result.rows);
          setNext(result.next);
        }
      },
      (cause) => {
        if (active) setError((cause as Error).message);
      },
    );
    return () => {
      active = false;
    };
  }, [after, selected, revision]);
  const visible = (rows ?? [])
    .filter(
      (row) =>
        row.title
          .toLocaleLowerCase("vi")
          .includes(filter.toLocaleLowerCase("vi")) &&
        (!category || row.category === category),
    )
    .sort((a, b) =>
      sort === "price"
        ? (a.listedPrice ?? 0) - (b.listedPrice ?? 0)
        : a.title.localeCompare(b.title, "vi"),
    );
  const detail = selected ? rows?.[0] : undefined;
  const productLink = (id: string) => {
    const p = new URLSearchParams(params);
    p.set("product", id);
    setParams(p);
  };
  const price = (row: ContentRow) =>
    row.orderable && row.listedPrice
      ? `${row.listedPrice.toLocaleString("vi-VN")} ₫`
      : "Theo báo giá";
  return (
    <section>
      <div className="commercePageTitle">
        <div>
          <h1>{detail?.title ?? "Danh mục sản phẩm"}</h1>
          <p>Danh mục đã công bố, giá mua hộ và mã hàng vật lý liên kết.</p>
        </div>
        <div className="commerceTools">
          {canEdit && <Link to="/crm/products/editor">Quản lý nội dung</Link>}
          {selected && (
            <button type="button" onClick={() => setParams({})}>
              Về danh mục
            </button>
          )}
        </div>
      </div>
      {error ? (
        <div className="commerceCard">
          <p role="alert">{error}</p>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Thử lại
          </button>
        </div>
      ) : !rows ? (
        <p role="status">Đang tải danh mục…</p>
      ) : selected ? (
        detail ? (
          <div className="commerceCard">
            <dl className="commerceDetails">
              <div>
                <dt>Mã sản phẩm</dt>
                <dd>{detail.id}</dd>
              </div>
              <div>
                <dt>Danh mục</dt>
                <dd>{detail.category || "—"}</dd>
              </div>
              <div>
                <dt>Giá công bố</dt>
                <dd>{price(detail)}</dd>
              </div>
              <div>
                <dt>Phân loại</dt>
                <dd>
                  {detail.catalogOptions?.join(", ") || detail.variants || "—"}
                </dd>
              </div>
              <div>
                <dt>Phiên bản</dt>
                <dd>{detail.version}</dd>
              </div>
            </dl>
            <div className="commerceTools">
              <Link to={`/products/${detail.slug}`}>Xem trang sản phẩm</Link>
              {canReadStock && (
                <Link
                  to={`/crm/products/stock?relation=productId&value=${encodeURIComponent(detail.id)}`}
                >
                  Mã hàng liên kết
                </Link>
              )}
              {canManageStock && (
                <Link
                  to={`/crm/products/stock?new=1&productId=${encodeURIComponent(detail.id)}&name=${encodeURIComponent(detail.title)}`}
                >
                  Tạo mã tồn
                </Link>
              )}
            </div>
          </div>
        ) : (
          <p className="commerceEmpty">Không tìm thấy sản phẩm.</p>
        )
      ) : (
        <div className="commerceCard">
          <div className="commerceFilter">
            <input
              aria-label="Tìm trên trang"
              placeholder="Tìm trên trang…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <select
              aria-label="Danh mục trên trang"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Mọi danh mục</option>
              {[
                ...new Set(rows.map((row) => row.category).filter(Boolean)),
              ].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <select
              aria-label="Sắp xếp trên trang"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="name">Tên A–Z</option>
              <option value="price">Giá tăng dần</option>
            </select>
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => setView("table")}
            >
              Danh sách
            </button>
            <button
              type="button"
              aria-pressed={view === "grid"}
              onClick={() => setView("grid")}
            >
              Lưới
            </button>
          </div>
          {!visible.length ? (
            <p className="commerceEmpty">Chưa có sản phẩm phù hợp.</p>
          ) : view === "table" ? (
            <div className="commerceTableScroll">
              <table>
                <thead>
                  <tr>
                    <th>Tên sản phẩm</th>
                    <th>Danh mục</th>
                    <th>Giá mua hộ</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <button
                          type="button"
                          className="commerceRecordLink"
                          onClick={() => productLink(row.id)}
                        >
                          {row.title}
                        </button>
                      </td>
                      <td>{row.category || "—"}</td>
                      <td>{price(row)}</td>
                      <td>
                        {canReadStock && (
                          <Link
                            to={`/crm/products/stock?relation=productId&value=${encodeURIComponent(row.id)}`}
                          >
                            Mã hàng liên kết
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="commerceHelpGrid">
              {visible.map((row) => (
                <article className="commerceCard" key={row.id}>
                  {row.mediaId && (
                    <img
                      className="commerceCatalogImage"
                      src={`/media/${encodeURIComponent(row.mediaId)}`}
                      alt={row.mediaAlt || row.title}
                    />
                  )}
                  <button
                    type="button"
                    className="commerceRecordLink"
                    onClick={() => productLink(row.id)}
                  >
                    {row.title}
                  </button>
                  <p>
                    {row.category} · {price(row)}
                  </p>
                </article>
              ))}
            </div>
          )}
          <div className="commercePagination">
            <span>{visible.length} sản phẩm trên trang</span>
            <button
              type="button"
              disabled={!history.length}
              onClick={() => {
                setAfter(history.at(-1));
                setHistory((old) => old.slice(0, -1));
              }}
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={!next}
              onClick={() => {
                setHistory((old) => [...old, after]);
                setAfter(next);
              }}
            >
              Trang sau
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

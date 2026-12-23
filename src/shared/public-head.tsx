import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import {
  publicMetadata,
  publicPageCursors,
  serializeSchema,
  type PublicMetadata,
} from "../../packages/domain/public-seo";

type Entry = { path: string; metadata: PublicMetadata };
const HeadContext = createContext<(entry: Entry | null) => void>(() => {});

function initialServerHead(path: string): Entry | null {
  const canonical = publicMetadata(path).canonical;
  if (!/^\/(products|posts)\//.test(path) || !canonical) return null;
  if (
    document.querySelector('link[rel="canonical"]')?.getAttribute("href") !==
    canonical
  )
    return null;
  if (
    document
      .querySelector('meta[name="robots"]')
      ?.getAttribute("content")
      ?.includes("noindex")
  )
    return null;
  try {
    const schema = JSON.parse(
      document.querySelector('script[type="application/ld+json"]')
        ?.textContent || "null",
    );
    const type = path.startsWith("/products/") ? "Product" : "Article";
    if (schema?.["@type"] !== type || schema.url !== canonical) return null;
    return {
      path,
      metadata: {
        title: document.title,
        description:
          document
            .querySelector('meta[name="description"]')
            ?.getAttribute("content") || "",
        canonical,
        article: type === "Article",
        indexable: true,
        schema,
        image:
          typeof schema.image === "string" &&
          schema.image.startsWith(`${new URL(canonical).origin}/media/`)
            ? schema.image
            : undefined,
      },
    };
  } catch {
    return null;
  }
}

export function applyPublicHead(doc: Document, metadata: PublicMetadata) {
  doc.title = metadata.title;
  // The public head has one owner. Remove server/bootstrap and previous-route tags together.
  doc.head
    .querySelectorAll(
      'link[rel="canonical"],meta[name="description"],meta[name="robots"],meta[property^="og:"],meta[name^="twitter:"],script[type="application/ld+json"]',
    )
    .forEach((node) => node.remove());
  function meta(key: string, value: string, property = false) {
    const node = doc.createElement("meta");
    node.setAttribute(property ? "property" : "name", key);
    node.content = value;
    doc.head.append(node);
  }
  meta("description", metadata.description);
  meta("robots", metadata.indexable ? "index,follow" : "noindex,follow");
  meta("og:title", metadata.title, true);
  meta("og:description", metadata.description, true);
  meta("og:type", metadata.article ? "article" : "website", true);
  meta("twitter:card", metadata.image ? "summary_large_image" : "summary");
  meta("twitter:title", metadata.title);
  meta("twitter:description", metadata.description);
  if (metadata.canonical) {
    const canonical = doc.createElement("link");
    canonical.rel = "canonical";
    canonical.href = metadata.canonical;
    doc.head.append(canonical);
    meta("og:url", metadata.canonical, true);
  }
  if (metadata.image) {
    meta("og:image", metadata.image, true);
    meta("twitter:image", metadata.image);
  }
  if (metadata.schema) {
    const schema = doc.createElement("script");
    schema.type = "application/ld+json";
    schema.textContent = serializeSchema(metadata.schema);
    doc.head.append(schema);
  }
}

export function PublicHeadProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const route = pathname.replace(/\/+$/, "") || "/";
  const cursors = publicPageCursors(route + search).toString();
  const metadataPath = route + (cursors ? `?${cursors}` : "");
  const [entry, setEntry] = useState<Entry | null>(() =>
    initialServerHead(route),
  );
  const metadata = useMemo(
    () =>
      entry?.path === route ? entry.metadata : publicMetadata(metadataPath),
    [entry, route, metadataPath],
  );
  useLayoutEffect(() => {
    applyPublicHead(document, metadata);
    setEntry((current) => (current && current.path !== route ? null : current));
  }, [metadata, route]);
  return (
    <HeadContext.Provider value={setEntry}>{children}</HeadContext.Provider>
  );
}

export function usePublicHead(path: string, metadata: PublicMetadata | null) {
  const publish = useContext(HeadContext);
  useLayoutEffect(() => {
    // Pending client reads may retain a matching, already rendered server entity.
    // A completed empty/error read publishes explicit noindex metadata instead.
    if (!metadata) return;
    publish({ path, metadata });
    return () => publish(null);
  }, [path, metadata, publish]);
}

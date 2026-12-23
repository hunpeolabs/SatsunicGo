/** Bounded published-only discovery. Never silently report a truncated sitemap. */
export type DiscoveryDocument = { id: string; slug: unknown };
export type DiscoveryReader = (
  source: string,
  after: string | undefined,
  size: number,
) => Promise<DiscoveryDocument[]>;
export async function discoverPublicPaths(read: DiscoveryReader) {
  const paths = new Set(["/", "/how-it-works", "/fees", "/products", "/posts"]);
  const groups = await Promise.all(
    ["products", "posts", "blogPublished"].map(async (source) => {
      const urls: string[] = [];
      let after: string | undefined;
      for (let page = 0; page < 10; page++) {
        const docs = await read(source, after, 200);
        for (const doc of docs) {
          const pattern =
            source === "products" ? /^[a-z0-9-]{2,100}$/ : /^[a-z0-9-]{1,100}$/;
          if (typeof doc.slug === "string" && pattern.test(doc.slug))
            urls.push(
              `/${source === "blogPublished" ? "posts" : source}/${doc.slug}`,
            );
        }
        if (docs.length < 200) return urls;
        const cursor = docs.at(-1)?.id;
        if (!cursor || cursor === after)
          throw Error("DISCOVERY_CURSOR_STALLED");
        after = cursor;
      }
      if ((await read(source, after, 1)).length)
        throw Error("DISCOVERY_CAPACITY_EXCEEDED");
      return urls;
    }),
  );
  for (const group of groups) for (const url of group) paths.add(url);
  return [...paths];
}
/** Single-entry cache and in-flight sharing bound repeated crawler reads per instance. */
export function publicDiscoveryCache(now: () => number = Date.now) {
  let value: string[] | undefined,
    expires = 0;
  let pending: Promise<string[]> | undefined;
  return (read: DiscoveryReader) => {
    if (value && now() < expires) return Promise.resolve(value);
    if (pending) return pending;
    pending = discoverPublicPaths(read)
      .then((paths) => {
        value = paths;
        expires = now() + 300_000;
        return paths;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}

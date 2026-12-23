import { expect, test, vi } from "vitest";
import {
  discoverPublicPaths,
  publicDiscoveryCache,
  type DiscoveryReader,
} from "../../functions/src/public-discovery";
function reader(count: number): DiscoveryReader {
  return async (source, after, size) =>
    Array.from(
      { length: Math.max(0, Math.min(size, count - Number(after ?? 0))) },
      (_, n) => ({
        id: String(Number(after ?? 0) + n + 1),
        slug: `${source.toLowerCase()}-${Number(after ?? 0) + n + 1}`,
      }),
    );
}
test("discovers past the previous 200-document cap, including the exact bounded limit", async () => {
  for (const count of [0, 201, 2000]) {
    const paths = await discoverPublicPaths(reader(count));
    expect(paths).toHaveLength(5 + count * 3);
    if (count) expect(paths).toContain(`/posts/blogpublished-${count}`);
  }
});
test("deduplicates shared post slugs, excludes invalid slugs and permits one-character posts", async () => {
  const paths = await discoverPublicPaths(async (source) =>
    source === "products"
      ? [
          { id: "a", slug: "x" },
          { id: "b", slug: "../private" },
          { id: "c", slug: null },
        ]
      : [
          { id: "a", slug: "x" },
          { id: "b", slug: "shared" },
        ],
  );
  expect(paths.filter((path) => path === "/posts/shared")).toHaveLength(1);
  expect(paths).toContain("/posts/x");
  expect(paths).not.toContain("/products/x");
  expect(paths.join()).not.toContain("private");
});
test("overflow and stalled cursors fail instead of returning a partial success", async () => {
  await expect(discoverPublicPaths(reader(2001))).rejects.toThrow(
    "DISCOVERY_CAPACITY_EXCEEDED",
  );
  await expect(
    discoverPublicPaths(async () =>
      Array.from({ length: 200 }, () => ({ id: "same", slug: "valid" })),
    ),
  ).rejects.toThrow("DISCOVERY_CURSOR_STALLED");
});
test("cache shares concurrent reads, expires, and retries dependency errors", async () => {
  let time = 0;
  const cached = publicDiscoveryCache(() => time);
  const read = vi.fn(reader(2));
  const [one, two] = await Promise.all([cached(read), cached(read)]);
  expect(one).toEqual(two);
  expect(read).toHaveBeenCalledTimes(3);
  await cached(read);
  expect(read).toHaveBeenCalledTimes(3);
  time = 300001;
  await expect(
    cached(async () => {
      throw Error("DEPENDENCY");
    }),
  ).rejects.toThrow("DEPENDENCY");
  await cached(read);
  expect(read).toHaveBeenCalledTimes(6);
});

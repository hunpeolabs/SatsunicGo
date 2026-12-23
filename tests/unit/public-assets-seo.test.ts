import { expect, test } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { publicMetadata } from "../../packages/domain/public-seo";
test("generated homepage and excluded shell have distinct signals and identical application bindings", () => {
  const root = mkdtempSync(join(tmpdir(), "seo-assets-"));
  try {
    mkdirSync(join(root, "dist/.vite"), { recursive: true });
    mkdirSync(join(root, "scripts"));
    writeFileSync(
      join(root, "dist/.vite/manifest.json"),
      JSON.stringify({
        "index.html": {
          isEntry: true,
          file: "assets/main.js",
          css: ["assets/main.css"],
        },
      }),
    );
    copyFileSync("index.html", join(root, "dist/index.html"));
    copyFileSync("firebase.json", join(root, "firebase.json"));
    copyFileSync(
      "scripts/public-assets.mjs",
      join(root, "scripts/public-assets.mjs"),
    );
    const result = spawnSync(process.execPath, ["scripts/public-assets.mjs"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    const home = readFileSync(join(root, "dist/index.html"), "utf8"),
      shell = readFileSync(join(root, "dist/shell.html"), "utf8");
    expect(home).toContain('href="https://satsunicgo.web.app/"');
    expect(home).toContain('content="index,follow"');
    const schema = JSON.parse(
      home.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1],
    );
    expect(schema).toEqual(publicMetadata("/").schema);
    expect(shell).toContain('content="noindex,follow"');
    expect(shell).not.toContain('rel="canonical"');
    expect(shell).not.toContain("application/ld+json");
    expect(shell).not.toContain("Mua hộ Mỹ, Nhật, Hàn");
    expect(shell).toContain("Bật JavaScript để xem trang này.");
    expect(shell).not.toContain("Bạn chọn món.");
    for (const html of [home, shell]) {
      expect(html).toContain('id="startup"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('src="/src/app/main.tsx"');
    }
    expect(home).toContain("thanh toán toàn bộ số tiền hiển thị");
    expect(home.split("<noscript>")[0]).toContain("Bạn chọn món.");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

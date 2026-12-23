import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
const artifacts =
  process.env.RECAPTCHA_E2E_ARTIFACT_DIR ??
  join(tmpdir(), "satsunicgo-risk-e2e");
export default defineConfig({
  testDir: ".",
  testMatch: "risk-recovery.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 20000,
  expect: { timeout: 4000 },
  use: { baseURL: "http://127.0.0.1:5207", headless: true },
  outputDir: join(artifacts, "permanent-risk-results"),
  reporter: [
    ["list"],
    ["json", { outputFile: join(artifacts, "permanent-risk-results.json") }],
  ],
  projects: (["chromium", "firefox", "webkit"] as const).map((name) => ({
    name,
    use: { browserName: name },
  })),
});

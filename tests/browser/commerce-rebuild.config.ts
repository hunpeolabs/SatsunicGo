import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "commerce-rebuild.spec.ts",
  workers: 1,
  timeout: 240000,
  use: { baseURL: "http://127.0.0.1:5207", browserName: "chromium" },
});

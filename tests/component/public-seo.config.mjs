import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/component/public-seo.test.tsx"],
    environment: "node",
    setupFiles: ["tests/component/guest-dom.setup.mjs"],
    testTimeout: 10000,
  },
});

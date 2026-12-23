import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/component/manual-purchase-hardening.test.tsx"],
    environment: "node",
    setupFiles: ["tests/component/guest-dom.setup.mjs"],
  },
});

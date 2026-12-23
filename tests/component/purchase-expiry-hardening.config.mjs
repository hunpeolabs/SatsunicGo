import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  test: {
    include: ["tests/component/purchase-expiry-hardening.test.ts"],
    environment: "node",
    setupFiles: ["tests/component/guest-dom.setup.mjs"],
  },
});

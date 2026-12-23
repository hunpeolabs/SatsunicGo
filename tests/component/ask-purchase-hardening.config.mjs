import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  test: {
    include: [
      "tests/component/ask-purchase-hardening.test.ts",
      "tests/component/ask-guest-handoff-hardening.test.ts",
      "tests/component/ask-image-owner-hardening.test.ts",
    ],
    environment: "node",
    setupFiles: ["tests/component/guest-dom.setup.mjs"],
  },
});

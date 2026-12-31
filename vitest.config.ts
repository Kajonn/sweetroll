import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The rewrite in next/ has its own config and workflow.
    exclude: ["node_modules", "dist", "web/**", "next/**"],
  },
});
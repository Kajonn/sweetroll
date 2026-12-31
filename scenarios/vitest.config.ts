import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { name: "scenarios", root: import.meta.dirname, globalSetup: "./server.ts" },
});

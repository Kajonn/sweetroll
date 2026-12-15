import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "server",
    globals: true,
    // Each database test file creates and drops its own database.
    fileParallelism: true,
    testTimeout: 15_000,
  },
});

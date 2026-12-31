import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "rules",
    globals: true,
  },
});

import { defineProject } from "vitest/config";
import { physics } from "./tools/physics.ts";

export default defineProject({
  plugins: [physics()],
  test: {
    name: "web",
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "tools/**/*.test.ts"],
    server: { deps: { inline: [/@dimforge/] } },
  },
});

import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { compressed } from "./tools/compressed.ts";
import { early } from "./tools/early.ts";
import { offline } from "./tools/offline.ts";
import { physics } from "./tools/physics.ts";

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const api = process.env.SWEETROLL_API ?? "http://127.0.0.1:4820";

// `vite build` makes the app and `vite build --mode stories` the page that
// shows every design component by itself.
export default defineConfig(({ mode }) => ({
  plugins: [react(), physics(), ...(mode === "stories" ? [] : [early(), offline(), compressed()])],
  worker: { format: "es", plugins: () => [physics()] },
  server: { port: 5180, strictPort: true, proxy: { "/api": api } },
  preview: { strictPort: true, proxy: { "/api": api } },
  build: {
    outDir: mode === "stories" ? "dist/stories" : "dist/app",
    manifest: true,
    // Written for whoever looks into a fault, but not announced and not served.
    sourcemap: "hidden",
    // Browsers without module preload still load the same files, a little later.
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: mode === "stories" ? page("stories.html") : page("index.html"),
      // Many small files are larger together than one. What most screens share is one file,
      // and what most screens of a campaign share is another.
      output: {
        codeSplitting: {
          groups: [
            { name: "start", tags: ["$initial"], priority: 2 },
            { name: "shared", test: /^(?!.*\/src\/campaigns\/)/, minShareCount: 10, priority: 1 },
            // Otherwise the list of scenes comes along wherever its icons are used.
            { name: "monitors", test: /\/icons\/monitor-/, priority: 1 },
            { name: "campaign", test: /\/src\/campaigns\//, minShareCount: 8, priority: 0 },
          ],
        },
      },
    },
  },
}));

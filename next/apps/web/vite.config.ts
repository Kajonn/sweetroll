import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const api = process.env.SWEETROLL_API ?? "http://127.0.0.1:4820";

// `vite build` makes the app and `vite build --mode stories` the page that
// shows every design component by itself.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { port: 5180, strictPort: true, proxy: { "/api": api } },
  preview: { strictPort: true, proxy: { "/api": api } },
  build: {
    outDir: mode === "stories" ? "dist/stories" : "dist/app",
    manifest: true,
    sourcemap: true,
    // Browsers without module preload still load the same files, a little later.
    modulePreload: { polyfill: false },
    rolldownOptions: { input: page(mode === "stories" ? "stories.html" : "index.html") },
  },
}));

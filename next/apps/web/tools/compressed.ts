import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { Plugin } from "vite";

const WORTH_IT = /\.(js|css|html|svg|json|webmanifest|wasm)$/;
const SMALLEST = 1024;

/** Writes each text file compressed next to itself, so the server never compresses while someone waits. */
export const compressed = (): Plugin => ({
  name: "sweetroll-compressed",
  apply: "build",
  writeBundle({ dir }) {
    if (dir === undefined) return;
    for (const name of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (!WORTH_IT.test(name) || name.startsWith(".vite")) continue;
      const file = join(dir, name);
      const content = readFileSync(file);
      if (content.length < SMALLEST) continue;
      const params = {
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        [constants.BROTLI_PARAM_SIZE_HINT]: content.length,
      };
      writeFileSync(`${file}.br`, brotliCompressSync(content, { params }));
      writeFileSync(`${file}.gz`, gzipSync(content, { level: 9 }));
    }
  },
});

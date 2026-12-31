import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Plugin, transformWithOxc } from "vite";

const WORKER = fileURLToPath(new URL("../src/offline/worker.ts", import.meta.url));

/** Dice fall only with a connection, and they are larger than the rest of the app. */
const ONLINE_ONLY = /\.(wasm|bin)$|\/worker-[^/]*\.js$/;

/** Builds the service worker, which has to know every file of the build. */
export function offline(): Plugin {
  let publicDir = "";
  return {
    name: "sweetroll-offline",
    apply: "build",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: "post",
      async handler(_options, bundle) {
        const files: Record<string, string> = {};
        const add = (name: string, content: string | Uint8Array) => {
          files[`/${name}`] = `sha256-${createHash("sha256").update(content).digest("base64")}`;
        };
        for (const [name, part] of Object.entries(bundle)) {
          if (name.endsWith(".map") || name.startsWith(".vite") || ONLINE_ONLY.test(name)) continue;
          add(name, part.type === "chunk" ? part.code : part.source);
        }
        for (const name of readdirSync(publicDir, { recursive: true, encoding: "utf8" })) {
          if (/\.\w+$/.test(name)) add(name, readFileSync(join(publicDir, name)));
        }
        this.emitFile({ type: "asset", fileName: "sw.js", source: await worker(files) });
      },
    },
  };
}

async function worker(files: Readonly<Record<string, string>>): Promise<string> {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  const list = JSON.stringify(sorted);
  const build = createHash("sha256").update(list).digest("hex").slice(0, 12);
  const { code } = await transformWithOxc(readFileSync(WORKER, "utf8"), WORKER);
  return `const BUILD = "${build}";\nconst FILES = ${list};\n${code}`;
}

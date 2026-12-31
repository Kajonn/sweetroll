import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Plugin, type Rolldown, transformWithOxc } from "vite";

/** Before the styles, which a script would wait for. */
const PLACE = "<!-- early -->";
const SCRIPT = fileURLToPath(new URL("../src/early/script.ts", import.meta.url));

/**
 * The screens where people wait for the app at the table. Their files load
 * together with the app when someone opens one of these addresses.
 */
const SCREENS: Readonly<Record<string, string>> = {
  "^/characters/[\\da-f-]{36}(/|$)": "src/characters/Character.tsx",
};

/** Puts src/early/script.ts into the page, where it runs before any file has loaded. */
export const early = (): Plugin => ({
  name: "sweetroll-early",
  transformIndexHtml: {
    order: "post",
    async handler(html, { bundle, chunk }) {
      const screens = bundle && chunk ? filesOf(bundle, chunk) : [];
      const { code } = await transformWithOxc(readFileSync(SCRIPT, "utf8"), SCRIPT, { sourcemap: false });
      // Only comments, spaces and the mark of a module go, so it stays readable in the page.
      const short = code.replaceAll(/^\s*\/\/.*\n|^\s+|^export \{\};\n/gm, "");
      const script = `<script>const SCREENS = ${JSON.stringify(screens)};\n${short}</script>`;
      if (!html.includes(PLACE)) throw new Error(`index.html has no ${PLACE}`);
      return html.replace(PLACE, () => script);
    },
  },
});

function filesOf(bundle: Rolldown.OutputBundle, entry: Rolldown.OutputChunk) {
  const chunks = Object.values(bundle).filter((part) => part.type === "chunk");
  const loaded = new Set(files(entry, chunks));
  return Object.entries(SCREENS).flatMap(([address, module]) => {
    const chunk = chunks.find(({ facadeModuleId }) => facadeModuleId?.endsWith(`/${module}`));
    if (chunk === undefined) return [];
    const needed = files(chunk, chunks).filter((file) => !loaded.has(file));
    return [[address, needed.map((file) => `/${file}`)]];
  });
}

/** Everything that a chunk needs before it can run. */
function files(chunk: Rolldown.OutputChunk, chunks: Rolldown.OutputChunk[], found = new Set<string>()) {
  if (found.has(chunk.fileName)) return [...found];
  found.add(chunk.fileName);
  for (const style of chunk.viteMetadata?.importedCss ?? []) found.add(style);
  for (const name of chunk.imports) {
    const needed = chunks.find(({ fileName }) => fileName === name);
    if (needed) files(needed, chunks, found);
  }
  return [...found];
}

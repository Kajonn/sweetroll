import type { Plugin } from "vite";

const PROGRAM = "\0sweetroll-physics";

/**
 * The physics of the dice wants to import its program as if it were a module,
 * which no browser does for all. Here it finds nothing, and src/dice/rapier.ts
 * gives it the program.
 */
export const physics = (): Plugin => ({
  name: "sweetroll-physics",
  enforce: "pre",
  resolveId: (id) => (id === "./rapier_wasm3d_bg.wasm" ? PROGRAM : undefined),
  load: (id) => (id === PROGRAM ? "export {};" : undefined),
});

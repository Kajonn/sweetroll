import * as rapier from "@dimforge/rapier3d-deterministic/exports.js";
import * as glue from "@dimforge/rapier3d-deterministic/rapier_wasm3d_bg.js";

export type Rapier = typeof rapier;

/** Starts the physics with its program, which is a file of its own. */
export async function startRapier(program: Response | Promise<Response> | BufferSource): Promise<Rapier> {
  const imports = { "./rapier_wasm3d_bg.js": glue as unknown as WebAssembly.ModuleImports };
  const { instance } =
    program instanceof Promise || program instanceof Response
      ? await WebAssembly.instantiateStreaming(program, imports)
      : await WebAssembly.instantiate(program, imports);
  glue.__wbg_set_wasm(instance.exports);
  return rapier;
}

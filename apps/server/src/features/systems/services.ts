import type { ErrorReporter } from "@sweetroll/rules";
import type { Pool } from "pg";
import type { AssetStore } from "../../kernel/asset-store.ts";
import { type CommandFailure, failure, type Kernel } from "../../kernel/command.ts";
import { createPackageLoaders, type PackageLoaders } from "./packages.ts";

/** What the system features need from the rest of the server. */
export type SystemServices = {
  readonly pool: Pool;
  readonly kernel: Kernel;
  readonly packages: PackageLoaders;
  readonly assets: AssetStore;
};

export const createSystemServices = (deps: {
  pool: Pool;
  assets: AssetStore;
  reportError?: ErrorReporter;
}): SystemServices => ({
  pool: deps.pool,
  kernel: { pool: deps.pool },
  packages: createPackageLoaders(deps),
  assets: deps.assets,
});

/** The answer for whatever does not exist or may not be known to exist. */
export const notFound: CommandFailure = failure("not_found", "Not found.");

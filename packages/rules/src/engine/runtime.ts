import { slotsForEntity } from "./effective-entry.ts";
import { findOwnedAction } from "./action-ownership.ts";
export type { EntryEdit } from "./entry-edits.ts";
export type { PushContext } from "./push-context.ts";
import type { PublishedExtensionLoader, PublishedPackageLoader } from "./package-loader.ts";
import { createEffectivePackageLoader, type EffectivePackageLoader } from "./composition-loader.ts";
import type { ErrorReporter } from "./errors.ts";
import { unqualifiedId, type ExtensionRef } from "../language/compose.ts";
export type { ExtensionRef } from "../language/compose.ts";
import { presetOptions } from "./presets.ts";
import { breakingFindings, checkVersionChange } from "./version-change.ts";

export type { VersionChangeDirection, VersionChangeReport } from "./version-change.ts";
import type { SystemPackageV1 } from "../package/schema/index.ts";

export { resolveGrantedAction } from "./resolve-entries.ts";
export type {
  GrantedActionOutcome,
  GrantedActionOwnership,
  GrantedActionRequest,
} from "./resolve-entries.ts";

export type * from "./runtime-types.ts";
import type {
  Composition,
  DefinitionId,
  PreparedResolution,
  RuntimeRequest,
  RuntimeResult,
  SystemRuntime,
  VersionId,
} from "./runtime-types.ts";
import { actionDeckId } from "../package/action-references.ts";
import { copyTemplate } from "../package/templates.ts";
import { entryName } from "./projection.ts";
import { pushOptions } from "./push.ts";
import { resolveCharacter } from "./resolve-character.ts";
import { decodeRuntimeState } from "./state.ts";

/** Published packages by version, or a loader that already puts extensions on their base version. */
type PackageSource =
  | { loadEffective: EffectivePackageLoader }
  | {
      loadPackage: PublishedPackageLoader;
      /** Required to resolve characters built with extensions. */
      loadExtensionPackage?: PublishedExtensionLoader;
      /** Reports unexpected package-load failures. */
      reportError?: ErrorReporter;
    };

export function createSystemRuntime(
  input: PackageSource & { authoritativeRollSecret: string },
): SystemRuntime {
  if (Buffer.byteLength(input.authoritativeRollSecret, "utf8") < 32) {
    throw new Error("Authoritative roll secret must be at least 32 UTF-8 bytes.");
  }
  const loadEffective = "loadEffective" in input ? input.loadEffective : createEffectivePackageLoader(input);

  const runtime: SystemRuntime = {
    async prepareVersionChange({ from, to, direction }) {
      const before = await loadEffectivePackage(loadEffective, from.systemVersionId, from.extensions);
      if (!before.ok) return before;
      const after = await loadEffectivePackage(loadEffective, to.systemVersionId, to.extensions);
      if (!after.ok) return after;
      const packages = { from: before.value, to: after.value };
      const findings = breakingFindings(packages.from, packages.to, direction);
      const same = sameComposition(from, to);
      return {
        ok: true,
        value: ({ entityId, state }) =>
          checkVersionChange({ ...packages, entityId, state, direction, findings, sameComposition: same }),
      };
    },

    async describeVersion(describeInput) {
      const loaded = await loadEffectivePackage(
        loadEffective,
        describeInput.versionId,
        describeInput.extensions,
      );
      if (!loaded.ok) return loaded;
      return {
        ok: true,
        value: {
          versionId: loaded.value.versionId,
          packageChecksum: loaded.value.integrity.checksum,
          entities: loaded.value.entities.map((entity) => ({
            id: entity.id,
            label: entity.label,
            kind: entity.kind ?? "playable",
            ...(entity.presetsFrom === undefined
              ? {}
              : { presets: presetOptions(entity, loaded.value.referenceData) ?? [] }),
            ...(describeInput.includeFields
              ? {
                  fields: entity.fields.filter(
                    (field) => field.kind !== "computed" && field.kind !== "image",
                  ),
                  slots: slotsForEntity(loaded.value, entity.id),
                }
              : {}),
          })),
          ...(describeInput.includeFields
            ? {
                templates: loaded.value.templates.map(({ id, label, kind, description, fields }) => {
                  const key = unqualifiedId(id);
                  return {
                    id: key.id,
                    label,
                    kind,
                    fields,
                    ...(key.origin === null ? {} : { extensionId: key.origin }),
                    ...(description === undefined ? {} : { description }),
                  };
                }),
              }
            : {}),
        },
      };
    },

    async prepareResolve(scope) {
      const loaded = await loadEffectivePackage(loadEffective, scope.versionId, scope.extensions);
      if (!loaded.ok) return loaded;
      const packageValue = loaded.value;
      const entity = packageValue.entities.find((candidate) => candidate.id === scope.entityId);
      if (entity === undefined) {
        return { ok: false, error: { code: "not_found", message: "Entity definition not found." } };
      }

      return {
        ok: true,
        value: Object.assign(
          (request: Pick<RuntimeRequest, "state" | "intent">) =>
            resolveCharacter(packageValue, entity, request, input.authoritativeRollSecret),
          {
            deckIdFor(actionId: DefinitionId) {
              const action = findOwnedAction(packageValue, entity.id, actionId);
              return action === undefined ? null : actionDeckId(action);
            },
            entryName: (entry: Parameters<PreparedResolution["entryName"]>[0]) =>
              entryName(packageValue, entry),
            copyTemplate: (...[template, place]: Parameters<PreparedResolution["copyTemplate"]>) =>
              copyTemplate(packageValue, entity.id, template, place),
            pushOptions({ state, parent, context }: Parameters<PreparedResolution["pushOptions"]>[0]) {
              const decoded = decodeRuntimeState(entity, state);
              return decoded.ok
                ? {
                    ok: true as const,
                    value: pushOptions(packageValue, entity, decoded.value, parent, context),
                  }
                : decoded;
            },
          },
        ),
      };
    },
    async resolve(request) {
      const prepared = await runtime.prepareResolve(request);
      return prepared.ok ? prepared.value(request) : prepared;
    },
  };
  return runtime;
}

/** Design 6.8: a base version plus extension versions, compared as a set. */

export function canonicalComposition(composition: Composition): {
  systemVersionId: VersionId;
  extensions: ExtensionRef[];
} {
  return {
    systemVersionId: composition.systemVersionId,
    extensions: [...composition.extensions]
      .map(({ extensionId, versionId }) => ({ extensionId, versionId }))
      .sort((a, b) => a.extensionId.localeCompare(b.extensionId)),
  };
}

export function sameComposition(left: Composition, right: Composition): boolean {
  return JSON.stringify(canonicalComposition(left)) === JSON.stringify(canonicalComposition(right));
}

async function loadEffectivePackage(
  loadEffective: EffectivePackageLoader,
  versionId: VersionId,
  extensions: readonly ExtensionRef[] | undefined,
): Promise<RuntimeResult<SystemPackageV1>> {
  const loaded = await loadEffective(versionId, extensions);
  return loaded.ok
    ? loaded
    : { ok: false, error: { code: loaded.error.code, message: loaded.error.message } };
}

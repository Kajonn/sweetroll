import { randomUUID } from "node:crypto";
import type { Workspace } from "@sweetroll/contracts";
import { blankSystemDocument, documentFromPackage } from "@sweetroll/rules/authoring";
import {
  decodeSystemExport,
  type ExtensionDocumentV1,
  type SystemDocumentV1,
} from "@sweetroll/rules/package";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  findReplay,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { isStorable } from "../../platform/storable-text.ts";
import { systemRights } from "../../policy/systems.ts";
import { attachArt, checkArt, draftArt, type Finding } from "./art.ts";
import { assessSystem, invalidPackage, toFinding } from "./assess.ts";
import { sourceChecksum } from "./drafts.ts";
import { importArt } from "./export.ts";
import {
  type DraftDocument,
  type DraftRecord,
  findSystem,
  findVersion,
  insertSystem,
  type SystemRecord,
  writeDraft,
} from "./records.ts";
import { notFound, type SystemServices } from "./services.ts";
import { workspaceJson } from "./workspace.ts";

// New systems and extensions. Each starts private, with a draft at revision 1.

type NewSystem = { readonly system: SystemRecord; readonly draft: DraftRecord };
export type Create<Result> = {
  /** What the person asked for, so that a retry is recognized. */
  readonly request: unknown;
  readonly systemId: string;
  readonly baseSystemId?: string;
  readonly baseVersionId?: string;
  readonly document: SystemDocumentV1 | ExtensionDocumentV1;
  answer(created: NewSystem): Result;
};

/** The first draft of a system or extension, with the row it belongs to. */
export function createWithDraft<Result>(
  kind: "system" | "extension",
): Feature<Create<Result>, { readonly artFindings: readonly Finding[] }, NewSystem, Result> {
  return {
    kind: `${kind}.create`,
    scope: "systems:write",
    receiptInput: ({ request }) => request,
    // Nothing exists yet; only the art of an imported or cloned document does.
    load: async (tx, { document }, principal) => ({
      artFindings: await checkArt(tx, principal.userId, document),
    }),
    canAccess: () => true,
    decide({ artFindings }, command, { principal, now }) {
      if (artFindings.length > 0) {
        return {
          ok: false,
          code: "unprocessable",
          message: "The rules use art that is not available.",
          details: { diagnostics: artFindings },
        };
      }
      const at = now.toISOString();
      const { document } = command;
      const created: NewSystem = {
        system: {
          systemId: command.systemId,
          kind,
          baseSystemId: command.baseSystemId ?? null,
          ownerId: principal.userId,
          name: document.metadata.name.trim() === "" ? "Untitled" : document.metadata.name,
          access: "private",
          lifecycle: "active",
          createdAt: at,
          updatedAt: at,
        },
        draft: {
          revision: 1,
          document: document as DraftDocument,
          sourceChecksum: sourceChecksum(document),
          baseVersionId: command.baseVersionId ?? null,
          updatedAt: at,
        },
      };
      return {
        ok: true,
        change: created,
        result: command.answer(created),
        audit: [{ scopeType: "system", scopeId: command.systemId, kind: `${kind}_created` }],
      };
    },
    async save(tx, _nothing, { system, draft }) {
      await insertSystem(tx, system);
      await writeDraft(tx, system.systemId, draft);
      await attachArt(tx, draftArt(system.systemId), draft.document);
    },
  };
}

export type SystemSource =
  | { readonly kind: "blank"; readonly name: string }
  | { readonly kind: "clone"; readonly versionId: string }
  | { readonly kind: "import"; readonly content: string };

type Started =
  | { ok: true; document: SystemDocumentV1; stored: string[] }
  | (CommandResult<never> & { ok: false });

/** The first document of a new system. `stored` is art that must go again when the system is not created. */
async function startFrom(
  services: SystemServices,
  principal: Principal,
  source: SystemSource,
): Promise<Started> {
  if (source.kind === "blank") return { ok: true, document: blankSystemDocument(source.name), stored: [] };
  if (source.kind === "clone") {
    const found = await findVersion(services.pool, source.versionId);
    if (found === undefined || found.system.kind !== "system") return notFound;
    if (!systemRights(principal, found.system).clone) return notFound;
    const pkg = await services.packages.loadSystem(source.versionId);
    return pkg === null ? notFound : { ok: true, document: documentFromPackage(pkg), stored: [] };
  }
  const decoded = decodeSystemExport(source.content);
  if (!decoded.ok) return invalidPackage(decoded.diagnostics.map(toFinding), "This is not a valid export.");
  if (!isStorable(decoded.value.package)) {
    return invalidPackage([], "This export contains characters that cannot be stored.");
  }
  const art = await importArt(services, principal.userId, decoded.value);
  if (!art.ok) return art;
  const document = documentFromPackage(decoded.value.package);
  const templates = document.templates.map((template) => {
    const image = template.image && art.images.get(template.image.fileId);
    return image === undefined
      ? template
      : { ...template, image: { ...image, description: template.image?.description ?? "" } };
  });
  return { ok: true, document: { ...document, templates }, stored: art.stored };
}

/** A replayed creation answers as it did then, unless what it created is gone. */
export async function stillThere<Result>(
  { pool }: SystemServices,
  replayed: CommandResult<Result>,
  systemIdOf: (result: Result) => string,
): Promise<CommandResult<Result>> {
  if (!replayed.ok) return replayed;
  return (await findSystem(pool, systemIdOf(replayed.result))) === undefined ? notFound : replayed;
}

export async function createSystem(
  services: SystemServices,
  principal: Principal,
  source: SystemSource,
  meta: CommandMeta,
): Promise<CommandResult<Workspace>> {
  const create = createWithDraft<Workspace>("system");
  const replayed = await findReplay<Workspace>(services, create, principal, source, meta);
  if (replayed !== undefined) return stillThere(services, replayed, (result) => result.system.systemId);
  const started = await startFrom(services, principal, source);
  if (!started.ok) return started;

  let created = false;
  try {
    const { document } = started;
    const { assessment } = assessSystem(document);
    const outcome = await runCommand(
      services.kernel,
      create,
      principal,
      {
        request: source,
        systemId: randomUUID(),
        document,
        answer: ({ system, draft }) => workspaceJson(system, draft, [], assessment),
      },
      meta,
    );
    created = outcome.ok && !outcome.replayed;
    return outcome;
  } finally {
    if (!created) await services.assets.release(started.stored);
  }
}

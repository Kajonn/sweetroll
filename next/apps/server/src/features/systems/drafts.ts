import type { ImageState } from "@sweetroll/contracts";
import { documentChecksum } from "@sweetroll/rules/authoring";
import type { SystemDocumentV1 } from "@sweetroll/rules/package";
import type { ImageDescriptor } from "@sweetroll/rules/schema";
import type { PoolClient } from "pg";
import type { Feature } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { systemRights } from "../../policy/systems.ts";
import { attachArt, checkArt, draftArt, type Finding } from "./art.ts";
import {
  type DraftDocument,
  type DraftRecord,
  type DraftState,
  findDraft,
  findSystem,
  type SystemKind,
  type SystemRecord,
  updateSystem,
  writeDraft,
} from "./records.ts";

// Changes to the draft of a system or extension. Whatever changes a draft
// raises its revision, and every change names the revision it was made from.

export type OpenDraft = { readonly system: SystemRecord; readonly draft: DraftRecord };
type OpenDraftWithArt = OpenDraft & { readonly artFindings: readonly Finding[] };

/** Loads a draft for a change. `kind` hides an extension from the system routes and the other way round. */
export async function lockDraft(
  tx: PoolClient,
  systemId: string,
  kind?: SystemKind,
): Promise<OpenDraft | undefined> {
  const system = await findSystem(tx, systemId, { lock: true });
  if (system === undefined || (kind !== undefined && system.kind !== kind)) return undefined;
  const draft = await findDraft(tx, systemId);
  return draft && { system, draft };
}

export const mayAuthor = (principal: Principal, { system }: { readonly system: SystemRecord }): boolean =>
  systemRights(principal, system).author;

/** The checksum that says whether a draft is still the one that was compiled. */
export const sourceChecksum = (document: DraftDocument): string =>
  documentChecksum(document as SystemDocumentV1);

export type SaveDraft = {
  readonly systemId: string;
  readonly kind: SystemKind;
  readonly document: DraftDocument;
  readonly sourceChecksum: string;
  /** For an extension: moves the draft to another version of its base system. */
  readonly baseVersionId?: string;
};
export type SavedDraft = { readonly system: SystemRecord; readonly draft: DraftState };

type DraftChange = { readonly system: SystemRecord; readonly draft: DraftRecord };

async function saveChange(tx: PoolClient, change: DraftChange, dropped: string[]): Promise<void> {
  const { system, draft } = change;
  await writeDraft(tx, system.systemId, draft);
  await updateSystem(tx, system);
  dropped.push(...(await attachArt(tx, draftArt(system.systemId), draft.document)));
}

/**
 * Replaces the document. A retry without a key is stopped by its revision, so
 * the key is optional. `dropped` receives the art to release after the commit.
 */
export function saveDraft(dropped: string[]): Feature<SaveDraft, OpenDraftWithArt, DraftChange, SavedDraft> {
  return {
    kind: "system.draft.save",
    scope: "systems:write",
    idempotency: "optional",
    // The checksum stands for the document.
    receiptInput: ({ document: _document, ...rest }) => rest,
    async load(tx, command, principal) {
      const open = await lockDraft(tx, command.systemId, command.kind);
      return open && { ...open, artFindings: await checkArt(tx, principal.userId, command.document) };
    },
    canAccess: mayAuthor,
    revision: ({ draft }) => draft.revision,
    decide({ system, draft, artFindings }, command, { now }) {
      if (artFindings.length > 0) {
        return {
          ok: false,
          code: "unprocessable",
          message: "The draft uses art that is not yours.",
          details: { diagnostics: artFindings },
        };
      }
      const updatedAt = now.toISOString();
      const { name } = command.document.metadata;
      const nextSystem = { ...system, name: name.trim() === "" ? system.name : name, updatedAt };
      const nextState: DraftState = {
        revision: draft.revision + 1,
        sourceChecksum: command.sourceChecksum,
        baseVersionId: command.baseVersionId ?? draft.baseVersionId,
        updatedAt,
      };
      return {
        ok: true,
        change: { system: nextSystem, draft: { ...nextState, document: command.document } },
        result: { system: nextSystem, draft: nextState },
      };
    },
    save: (tx, _open, change) => saveChange(tx, change, dropped),
  };
}

export type ChangeArt = {
  readonly systemId: string;
  readonly templateId: string;
  /** What the person sent, so that a retry is recognized. Null removes the art. */
  readonly upload: {
    readonly description: string;
    readonly contentType: string;
    readonly sha256: string;
  } | null;
  readonly image: ImageDescriptor | null;
};

/** Sets or removes the art of one template of a draft. */
export function changeArt(dropped: string[]): Feature<ChangeArt, OpenDraftWithArt, DraftChange, ImageState> {
  return {
    kind: "system.art.change",
    scope: "systems:write",
    receiptInput: ({ image: _image, ...rest }) => rest,
    async load(tx, command, principal) {
      const open = await lockDraft(tx, command.systemId);
      const templates = command.image === null ? [] : [{ id: command.templateId, image: command.image }];
      return open && { ...open, artFindings: await checkArt(tx, principal.userId, { templates }) };
    },
    canAccess: mayAuthor,
    revision: ({ draft }) => draft.revision,
    decide({ system, draft, artFindings }, { templateId, image }, { now }) {
      if (system.lifecycle === "archived") {
        return { ok: false, code: "conflict", message: "Recover the system before you change its art." };
      }
      if (artFindings.length > 0 || !draft.document.templates.some(({ id }) => id === templateId)) {
        return { ok: false, code: "unprocessable", message: "This art or its item is no longer there." };
      }
      const document = {
        ...draft.document,
        templates: draft.document.templates.map((template) => {
          if (template.id !== templateId) return template;
          const { image: _previous, ...rest } = template;
          return image === null ? rest : { ...rest, image };
        }),
      } as DraftDocument;
      const updatedAt = now.toISOString();
      const next = {
        ...draft,
        document,
        revision: draft.revision + 1,
        sourceChecksum: sourceChecksum(document),
        updatedAt,
      };
      return {
        ok: true,
        change: { system: { ...system, updatedAt }, draft: next },
        result: { revision: next.revision, image },
        audit: [
          {
            scopeType: "system",
            scopeId: system.systemId,
            kind: "system_art_changed",
            details: { templateId, assetId: image?.fileId ?? null },
          },
        ],
      };
    },
    save: (tx, _open, change) => saveChange(tx, change, dropped),
  };
}

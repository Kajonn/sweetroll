import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import type { ScenarioActor } from "./runner.ts";

export type Revision = { revision: number };

/** Saves a document in a new system and publishes it as version 1.0.0. The actor needs `systems:write`. */
export async function publishSystem(
  author: ScenarioActor,
  document: SystemDocumentV1,
): Promise<{ systemId: string; versionId: string; draftRevision: number }> {
  const {
    system: { systemId },
    draft,
  } = await author.command<{ system: { systemId: string }; draft: Revision }>(
    "POST /systems",
    { name: document.metadata.name },
    201,
  );
  const saved = await author.json<{ draft: Revision }>(`PUT /systems/${systemId}/draft`, {
    document,
    expectedRevision: draft.revision,
  });
  const { versionId } = await author.command<{ versionId: string }>(
    `POST /systems/${systemId}/publish`,
    {
      expectedRevision: saved.draft.revision,
      semanticVersion: "1.0.0",
    },
    201,
  );
  return { systemId, versionId, draftRevision: saved.draft.revision };
}

/** Saves a changed document of a system and publishes it as the next version. */
export async function publishNext(
  author: ScenarioActor,
  systemId: string,
  document: SystemDocumentV1,
  semanticVersion: string,
  acknowledgeBreaking = false,
): Promise<string> {
  const { draft } = await author.json<{ draft: Revision }>(`GET /systems/${systemId}`);
  const saved = await author.json<{ draft: Revision }>(`PUT /systems/${systemId}/draft`, {
    document,
    expectedRevision: draft.revision,
  });
  const { versionId } = await author.command<{ versionId: string }>(
    `POST /systems/${systemId}/publish`,
    {
      expectedRevision: saved.draft.revision,
      semanticVersion,
      acknowledgeBreaking,
    },
    201,
  );
  return versionId;
}

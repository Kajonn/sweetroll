import type { ActivityEntry, AuditEntry } from "../../kernel/records.ts";
import type { CharacterRecord } from "./records.ts";

/** What a change to a character leaves behind, with its revision after the change. */
export function characterEvent(
  character: Pick<CharacterRecord, "characterId" | "revision" | "placement">,
  kind: string,
  payload: Readonly<Record<string, unknown>> = {},
  more: { readonly rollId?: string; readonly details?: Readonly<Record<string, unknown>> } = {},
): { activity: ActivityEntry[]; audit: AuditEntry[]; topics: string[] } {
  const { characterId, revision, placement } = character;
  const campaignId = placement?.campaignId;
  return {
    activity: [
      {
        kind,
        characterId,
        characterRevision: revision,
        ...(campaignId !== undefined && { campaignId }),
        ...(more.rollId !== undefined && { rollId: more.rollId }),
        payload,
      },
    ],
    audit: [{ scopeType: "character", scopeId: characterId, kind, details: more.details ?? payload }],
    topics: [`character:${characterId}`, ...(campaignId === undefined ? [] : [`campaign:${campaignId}`])],
  };
}

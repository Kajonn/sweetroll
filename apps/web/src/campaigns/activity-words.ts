import { texts } from "../i18n/texts.ts";
import type { TableEvent } from "./session/rolls.ts";

const t = texts("campaignActivityWords", {
  untitled: "Note without a title",
  content_created: "Note “{title}” written",
  content_updated: "Note “{title}” changed",
  content_deleted: "Note “{title}” deleted",
  content_recovered: "Note “{title}” brought back",
  content_grants_replaced: "Note “{title}” is for other players now",
  template_create: "New campaign item",
  template_update: "Campaign item changed",
  template_archive: "Campaign item archived",
  template_recover: "Campaign item brought back",
  system_version_upgraded: "Moved to newer rules",
  system_version_reverted: "Went back to the rules before",
  extension_added: "Extension added to the rules",
  extension_removed: "Extension taken out of the rules",
  extension_upgraded: "Extension moved to a newer version",
  other: "Something changed",
});

const OF_NOTES = [
  "content_created",
  "content_updated",
  "content_deleted",
  "content_recovered",
  "content_grants_replaced",
] as const;
const OF_ITEMS = ["template_create", "template_update", "template_archive", "template_recover"] as const;
const OF_RULES = [
  "system_version_upgraded",
  "system_version_reverted",
  "extension_added",
  "extension_removed",
  "extension_upgraded",
] as const;

const among = <Kind extends string>(kinds: readonly Kind[], kind: string): Kind | undefined =>
  kinds.find((known) => known === kind);

/** What happened, when it was no roll. */
export function sentence({ kind, noteTitle }: Pick<TableEvent, "kind" | "noteTitle">): string {
  const ofNote = among(OF_NOTES, kind);
  if (ofNote) return t(ofNote, { title: noteTitle?.trim() || t("untitled") });
  return t(among(OF_ITEMS, kind) ?? among(OF_RULES, kind) ?? "other");
}

/** The screen below the campaign where it can be looked at, for whoever may see that. */
export function placeOf(
  { kind, sourceContentId }: Pick<TableEvent, "kind" | "sourceContentId">,
  gm: boolean,
): string | undefined {
  if (sourceContentId !== null) return `notes/${sourceContentId}`;
  if (among(OF_ITEMS, kind)) return "items";
  return gm && among(OF_RULES, kind) ? "rules" : undefined;
}

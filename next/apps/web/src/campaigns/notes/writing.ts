import type { Content } from "@sweetroll/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useKeyed } from "../../api/change.ts";
import { useCampaign } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import type { NoteAudience } from "./notes.ts";

/** A note as someone writes it. The tags stand in one line, with commas between them. */
export type NoteText = {
  readonly title: string;
  readonly body: string;
  readonly tags: string;
  readonly audience: NoteAudience;
  /** The players who read it, if it is for selected ones. */
  readonly readers: readonly string[];
};

/** What someone writes, and the note as it was when they began. */
export type Writing = { readonly text: NoteText; readonly from: Content | null };

export const writingOf = (from: Content | null, audience: NoteAudience = "gm_only"): Writing => ({
  from,
  text: {
    title: from?.title ?? "",
    body: from?.body ?? "",
    tags: from?.tags.join(", ") ?? "",
    audience: from?.audience ?? audience,
    readers: from?.grantedUserIds ?? [],
  },
});

export const tagsOf = (typed: string): string[] => [
  ...new Set(
    typed
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag !== ""),
  ),
];

const isSame = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((text, place) => text === other[place]);

/** What is to be sent of a note that was there already: only what is different now. */
export function changeOf(from: Content, { title, body, tags, audience, readers }: NoteText) {
  const content = {
    ...(title.trim() !== from.title && { title: title.trim() }),
    ...(body !== from.body && { body }),
    ...(!isSame(tagsOf(tags), from.tags) && { tags: tagsOf(tags) }),
    ...(audience !== from.audience && { audience }),
  };
  const named = [...readers].sort();
  const isNamed = audience === "selected_players" && !isSame(named, [...(from.grantedUserIds ?? [])].sort());
  return {
    content: Object.keys(content).length > 0 ? content : undefined,
    readers: isNamed ? named : undefined,
  };
}

export const isChanged = ({ from, text }: Writing): boolean => {
  if (from === null) return text.title.trim() !== "" || text.body !== "";
  const { content, readers } = changeOf(from, text);
  return content !== undefined || readers !== undefined;
};

/** Saves what someone wrote. */
export function useSaveNote({
  onDone,
  onStep,
}: {
  onDone: (note: Content) => void;
  /** The first of two steps is done, so a second try goes on from there. */
  onStep: (writing: Writing) => void;
}) {
  const { campaignId, gm } = useCampaign();
  const client = useQueryClient();
  const write = useKeyed("POST /campaigns/{campaignId}/content");
  const edit = useKeyed("PATCH /content/{contentId}");
  const name = useKeyed("POST /content/{contentId}/grants");
  return useMutation({
    mutationFn: async ({ from, text }: Writing): Promise<Content> => {
      const { title, body, tags, audience, readers } = text;
      if (from === null) {
        const written = { title: title.trim(), body, tags: tagsOf(tags) };
        const shared = { audience, ...(audience === "selected_players" && { grantedUserIds: readers }) };
        const note = { ...written, ...(gm && shared) };
        return (await write({ params: { campaignId }, body: note })) as Content;
      }
      const params = { contentId: from.contentId };
      const change = changeOf(from, text);
      let note = from;
      // Who reads it comes first: so nobody reads it in between who should not.
      if (change.readers) {
        const command = { grantedUserIds: change.readers, expectedContentRevision: note.revision };
        note = (await name({ params, body: command })) as Content;
        onStep({ from: note, text });
      }
      if (change.content) {
        const command = { ...change.content, expectedContentRevision: note.revision };
        note = (await edit({ params, body: command })) as Content;
      }
      return note;
    },
    onSuccess: (note) => {
      client.setQueryData(campaignKey(campaignId, "notes", note.contentId), note);
      onDone(note);
    },
    onSettled: () => client.invalidateQueries({ queryKey: campaignKey(campaignId, "notes") }),
  });
}

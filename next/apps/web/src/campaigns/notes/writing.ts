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

type Step =
  | { readonly readers: readonly string[] }
  | { readonly content: NonNullable<ReturnType<typeof changeOf>["content"]> };

/**
 * A change in steps, since the text and its readers are saved one after the
 * other. In between, nobody reads a text that is not for them: who is no
 * longer to read it goes before the text changes, and who is new comes after.
 */
export function stepsOf(from: Content, text: NoteText): readonly Step[] {
  const { content, readers } = changeOf(from, text);
  if (content === undefined) return readers ? [{ readers }] : [];
  if (readers === undefined) return [{ content }];
  // As long as the note is not for selected players, naming them shows nothing.
  if (from.audience !== "selected_players") return [{ readers }, { content }];
  const now = from.grantedUserIds ?? [];
  const staying = readers.filter((reader) => now.includes(reader));
  return [
    ...(staying.length < now.length ? [{ readers: staying }] : []),
    { content },
    ...(staying.length < readers.length ? [{ readers }] : []),
  ];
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
  /** A part of it is done, so a second try goes on from there. */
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
      let note = from;
      for (const step of stepsOf(from, text)) {
        const seen = { expectedContentRevision: note.revision };
        note = (await ("readers" in step
          ? name({ params, body: { grantedUserIds: step.readers, ...seen } })
          : edit({ params, body: { ...step.content, ...seen } }))) as Content;
        onStep({ from: note, text });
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

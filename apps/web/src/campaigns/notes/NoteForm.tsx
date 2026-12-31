import type { Content } from "@sweetroll/contracts";
import { type FormEvent, useState } from "react";
import { ApiError } from "../../api/call.ts";
import { Button } from "../../design/Button.tsx";
import { CheckField, Choices, LongTextField, SelectField, TextField } from "../../design/Field.tsx";
import { Group, Stack } from "../../design/Frame.tsx";
import { Notice, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useUnsaved } from "../../shell/unsaved.ts";
import { useCampaign } from "../CampaignContext.ts";
import { namesOfAll } from "../people.ts";
import { NOTE_AUDIENCES, type NoteAudience, noteAudienceName } from "./notes.ts";
import styles from "./note.module.css";
import { isChanged, type NoteText, useSaveNote, type Writing, writingOf } from "./writing.ts";

const t = texts("noteForm", {
  note: "Note",
  name: "Title",
  needsName: "Give it a title.",
  text: "Text",
  tags: "Tags",
  tagsHint: "Words to find it by, with commas between them.",
  whoSees: "Who sees it",
  onlyYou: "Only you see it.",
  players: "The players who see it",
  needsPlayer: "Choose at least one player.",
  noPlayers: "There are no players in the campaign yet.",
  save: "Save",
  cancel: "Cancel",
  changed: "Someone changed this note while you wrote",
  changedText: "It says this now:",
  theirs: "Go on with theirs",
  mine: "Keep what I wrote",
});

type Wrong = Partial<Record<"title" | "readers", string>>;

const keyOf = (campaignId: string, note: Content | null) => ["note", campaignId, note?.contentId ?? "new"];

/** Something that someone wrote on this note before, and did not save. */
export const useUnsavedNote = (campaignId: string, note: Content | null) =>
  useUnsaved<Writing>(keyOf(campaignId, note));

/** Writes a new note, or changes one. */
export function NoteForm({
  note,
  onSaved,
  onCancel,
}: {
  note: Content | null;
  onSaved: (note: Content) => void;
  onCancel: () => void;
}) {
  const { campaignId, gm, open, connected } = useCampaign();
  const [unsaved, setUnsaved] = useUnsavedNote(campaignId, note);
  const [writing, setWriting] = useState(() => unsaved ?? writingOf(note, gm ? "gm_only" : "owner_only"));
  const [wrong, setWrong] = useState<Wrong>({});
  const { from, text } = writing;
  const set = (next: Writing) => {
    setWriting(next);
    setUnsaved(isChanged(next) ? next : undefined);
  };
  const change = (part: Partial<NoteText>) => {
    set({ from, text: { ...text, ...part } });
    setWrong({});
  };
  const save = useSaveNote({
    onDone: (saved) => {
      setUnsaved(undefined);
      onSaved(saved);
    },
    onStep: set,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const wrong = {
      ...(text.title.trim() === "" && { title: t("needsName") }),
      ...(text.audience === "selected_players" && text.readers.length === 0 && { readers: t("needsPlayer") }),
    };
    setWrong(wrong);
    if (wrong.title) event.currentTarget.querySelector("input")?.focus();
    if (Object.keys(wrong).length === 0) save.mutate(writing);
  };
  // What is on the server now was not there when this began.
  const isNewer = note !== null && from !== null && note.revision > from.revision;
  const theirs = isNewer && !save.isPending ? note : undefined;
  // Nothing was written yet, so there is nothing to ask about.
  if (theirs && !isChanged(writing)) setWriting(writingOf(theirs));
  const isConflict = save.error instanceof ApiError && save.error.code === "conflict";
  return (
    <form onSubmit={submit}>
      <Stack>
        {theirs && (
          <Notice tone="warn" urgent title={t("changed")}>
            <p>{t("changedText")}</p>
            <p>
              <strong>{theirs.title}</strong>
            </p>
            <p className={styles.text}>{theirs.body}</p>
            <Group>
              <Button onClick={() => set(writingOf(theirs))}>{t("theirs")}</Button>
              <Button onClick={() => set({ from: theirs, text })}>{t("mine")}</Button>
            </Group>
          </Notice>
        )}
        <Section title={t("note")}>
          <TextField
            label={t("name")}
            value={text.title}
            maxLength={200}
            autoComplete="off"
            error={wrong.title}
            onChange={(event) => change({ title: event.target.value })}
          />
          <LongTextField
            label={t("text")}
            value={text.body}
            rows={12}
            maxLength={100_000}
            onChange={(event) => change({ body: event.target.value })}
          />
          <TextField
            label={t("tags")}
            hint={t("tagsHint")}
            value={text.tags}
            autoComplete="off"
            onChange={(event) => change({ tags: event.target.value })}
          />
          {gm ? <WhoSees text={text} error={wrong.readers} onChange={change} /> : <p>{t("onlyYou")}</p>}
          {save.error && !(isConflict && theirs) && <Problem error={save.error} />}
          <Group>
            <Button
              look="primary"
              submit
              disabled={!open || !connected || theirs !== undefined}
              busy={save.isPending}
            >
              {t("save")}
            </Button>
            <Button
              look="quiet"
              onClick={() => {
                setUnsaved(undefined);
                onCancel();
              }}
            >
              {t("cancel")}
            </Button>
          </Group>
        </Section>
      </Stack>
    </form>
  );
}

function WhoSees({
  text: { audience, readers },
  error,
  onChange,
}: {
  text: NoteText;
  error: string | undefined;
  onChange: (part: Partial<NoteText>) => void;
}) {
  const { overview } = useCampaign();
  const names = namesOfAll(overview.people);
  const players = overview.people.filter(({ role }) => role === "player");
  return (
    <>
      <SelectField
        label={t("whoSees")}
        value={audience}
        onChange={(event) => onChange({ audience: event.target.value as NoteAudience })}
      >
        {NOTE_AUDIENCES.map((audience) => (
          <option key={audience} value={audience}>
            {noteAudienceName(audience)}
          </option>
        ))}
      </SelectField>
      {audience === "selected_players" && (
        <Choices label={t("players")} error={error}>
          {players.length === 0 && <p>{t("noPlayers")}</p>}
          {players.map(({ userId }) => (
            <CheckField
              key={userId}
              label={names.get(userId) ?? ""}
              checked={readers.includes(userId)}
              onChange={(event) =>
                onChange({
                  readers: event.target.checked
                    ? [...readers, userId]
                    : readers.filter((other) => other !== userId),
                })
              }
            />
          ))}
        </Choices>
      )}
    </>
  );
}

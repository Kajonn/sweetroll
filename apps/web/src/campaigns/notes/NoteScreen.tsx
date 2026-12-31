import type { Content } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { ApiError } from "../../api/call.ts";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Ago } from "../../design/Ago.tsx";
import { Button } from "../../design/Button.tsx";
import { Menu } from "../../design/Overlay.tsx";
import { Empty } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import { nameIn } from "../people.ts";
import { NoteForm, useUnsavedNote } from "./NoteForm.tsx";
import { noteAudienceName } from "./notes.ts";
import styles from "./note.module.css";
import { noteTitle, OneTap, useOneTap } from "./RecentNotes.tsx";

const t = texts("note", {
  notes: "Notes",
  note: "Note",
  new: "New note",
  gone: "This note is not here",
  goneText: "It was deleted, or it is not for you any more.",
  all: "Go to the notes",
  empty: "It has no text yet.",
  edit: "Edit",
  more: "More",
  delete: "Delete",
  by: "by {name}",
});

const useBack = () => ({ name: t("notes"), path: `${useCampaign().home}/notes` });

export function NewNote() {
  const [, navigate] = useLocation();
  const back = useBack();
  return (
    <Below title={t("new")} to={back}>
      <NoteForm
        note={null}
        onSaved={({ contentId }) => navigate(`${back.path}/${contentId}`, { replace: true })}
        onCancel={() => navigate(back.path, { replace: true })}
      />
    </Below>
  );
}

/** One note, to read and for those who may to change. */
export function NoteScreen({ contentId }: { contentId: string }) {
  const call = useCall();
  const back = useBack();
  const { campaignId } = useCampaign();
  const {
    data: note,
    error,
    refetch,
  } = useCampaignRead(["notes", contentId], (signal) =>
    call("GET /content/{contentId}", { params: { contentId } }, { signal }),
  );
  const isGone = error instanceof ApiError && [400, 403, 404].includes(error.status);
  if (isGone || (note && note.campaignId !== campaignId))
    return (
      <Below title={t("note")} to={back}>
        <Empty title={t("gone")} action={linkTo(back.path)(t("all"))}>
          {t("goneText")}
        </Empty>
      </Below>
    );
  if (note === undefined)
    return (
      <Below title={t("note")} to={back}>
        {error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />}
      </Below>
    );
  return <OneNote note={note} />;
}

function OneNote({ note }: { note: Content }) {
  const { campaignId, gm, open, connected, overview } = useCampaign();
  const back = useBack();
  const [unsaved] = useUnsavedNote(campaignId, note);
  const [editing, setEditing] = useState(unsaved !== undefined);
  const { done, failed, busy, show } = useOneTap();
  const remove = useDelete();
  const { audience, body, creatorId, grantedUserIds, tags, updatedAt } = note;
  const { userId } = overview.you;
  if (editing)
    return (
      <Below title={noteTitle(note)} to={back}>
        <NoteForm note={note} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
      </Below>
    );
  const readers = grantedUserIds?.map((userId) => nameIn(overview, userId)).join(", ");
  const detail = [
    `${noteAudienceName(audience)}${audience === "selected_players" && readers ? `: ${readers}` : ""}`,
    ...(creatorId === userId ? [] : [t("by", { name: nameIn(overview, creatorId) })]),
    ...tags,
  ];
  return (
    <Below
      title={noteTitle(note)}
      detail={
        <>
          {detail.map((text) => `${text} · `).join("")}
          <Ago at={updatedAt} />
        </>
      }
      to={back}
      actions={
        open &&
        (gm || creatorId === userId) && (
          <>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              {t("edit")}
            </Button>
            {gm && <OneTap note={note} disabled={!connected} busy={busy === note.contentId} onShow={show} />}
            <Menu
              label={t("more")}
              icon={Ellipsis}
              items={[
                {
                  label: t("delete"),
                  icon: Trash2,
                  danger: true,
                  onSelect: () => remove.of(note),
                },
              ]}
            />
          </>
        )
      }
    >
      {failed && <Problem error={failed} />}
      {remove.error && <Problem error={remove.error} />}
      {done}
      {body.trim() === "" ? <Empty title={t("empty")} /> : <p className={styles.text}>{body}</p>}
    </Below>
  );
}

/** Takes the note away for everyone. The list says so, and gives it back. */
function useDelete() {
  const { campaignId, home } = useCampaign();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const change = useChange("DELETE /content/{contentId}", {
    onDone: (deleted) => navigate(`${home}/notes`, { state: { deleted } }),
    after: () => client.invalidateQueries({ queryKey: campaignKey(campaignId, "notes") }),
  });
  return {
    error: change.error,
    of: ({ contentId, revision }: Content) =>
      change.mutate({ params: { contentId }, body: { expectedContentRevision: revision } }),
  };
}

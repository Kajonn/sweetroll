import type { Content, ContentStatus, ContentSummary } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Plus, Undo2 } from "lucide-react";
import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { Ago } from "../../design/Ago.tsx";
import { Button } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { List, Row } from "../../design/List.tsx";
import { More } from "../../design/More.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import { NewNote, NoteScreen } from "./NoteScreen.tsx";
import { NoteRow, noteTitle, OneTap, useOneTap } from "./RecentNotes.tsx";
import { SeeAs } from "./SeeAs.tsx";

const t = texts("notes", {
  title: "Notes",
  new: "New",
  seeAs: "See as a player",
  find: "Find a note",
  notFound: "No note has this in its title or its tags",
  none: "No notes yet",
  noneText: "Plans, handouts, what happened last time.",
  noneForPlayers: "What your GM shows you is here, with the notes that you write for yourself.",
  gone: "“{title}” is deleted",
  deleted: "Deleted notes",
  noDeleted: "There are none.",
  recover: "Recover",
  recoverOf: "Recover “{title}”",
  recovered: "“{title}” is back",
});

/** The notes of a campaign, one of them, or how they look to someone else. */
export default function Notes() {
  const { item } = useParams<{ item?: string }>();
  const { gm } = useCampaign();
  if (item === undefined) return <AllNotes />;
  if (item === "new") return <NewNote />;
  if (item === "seen-by" && gm) return <SeeAs />;
  return <NoteScreen key={item} contentId={item} />;
}

function useNotes(status: ContentStatus) {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["notes", "list", status], (signal) =>
    allPages<ContentSummary>(async (cursor) => {
      const query = { status, limit: 100, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/content", input, { signal });
      return { items: page.content, nextCursor: page.nextCursor };
    }),
  );
}

/** From here on a search helps more than it takes room. */
const MANY = 12;

const holds = ({ title, tags }: ContentSummary, wanted: string) =>
  [title, ...tags].some((text) => text.toLocaleLowerCase().includes(wanted));

function AllNotes() {
  const { gm, home, open, connected } = useCampaign();
  const { data: notes, error, refetch } = useNotes("active");
  const { done, failed, busy, show } = useOneTap();
  const [text, setText] = useState("");
  const [askedDeleted, setAskedDeleted] = useState(false);
  const recover = useRecover();
  const found = notes?.filter((note) => holds(note, text.trim().toLocaleLowerCase())) ?? [];
  return (
    <Below
      title={t("title")}
      actions={
        <>
          {open && (
            <LinkButton to={`${home}/notes/new`} look="primary" icon={Plus}>
              {t("new")}
            </LinkButton>
          )}
          {gm && (
            <LinkButton to={`${home}/notes/seen-by`} icon={Eye}>
              {t("seeAs")}
            </LinkButton>
          )}
        </>
      }
    >
      {recover.notice}
      {error && !notes && <Problem error={error} onRetry={() => void refetch()} />}
      {failed && <Problem error={failed} />}
      {done}
      {!notes && !error && <Loading />}
      {notes?.length === 0 && <Empty title={t("none")}>{t(gm ? "noneText" : "noneForPlayers")}</Empty>}
      {notes && notes.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {notes && notes.length > 0 && found.length === 0 && <Empty title={t("notFound")} />}
      {found.length > 0 && (
        <List label={t("title")}>
          {found.map((note) => (
            <NoteRow
              key={note.contentId}
              note={note}
              after={
                gm &&
                open && (
                  <OneTap note={note} disabled={!connected} busy={busy === note.contentId} onShow={show} />
                )
              }
            />
          ))}
        </List>
      )}
      <More label={t("deleted")} onOpen={() => setAskedDeleted(true)}>
        {askedDeleted && <Deleted onRecover={recover.of} busy={recover.busy} />}
      </More>
    </Below>
  );
}

function Deleted({
  onRecover,
  busy,
}: {
  onRecover: (note: ContentSummary) => void;
  busy: string | undefined;
}) {
  const { open, connected } = useCampaign();
  const { data: notes, error, refetch } = useNotes("deleted");
  if (!notes) return error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />;
  if (notes.length === 0) return <p>{t("noDeleted")}</p>;
  return (
    <List label={t("deleted")}>
      {notes.map((note) => (
        <Row
          key={note.contentId}
          title={noteTitle(note)}
          detail={<Ago at={note.updatedAt} />}
          after={
            open && (
              <Button
                icon={Undo2}
                aria-label={t("recoverOf", { title: noteTitle(note) })}
                disabled={!connected}
                busy={busy === note.contentId}
                onClick={() => onRecover(note)}
              >
                {t("recover")}
              </Button>
            )
          }
        />
      ))}
    </List>
  );
}

/** Brings a deleted note back, also the one that was deleted a moment ago. */
function useRecover() {
  const { campaignId, connected } = useCampaign();
  const client = useQueryClient();
  const [here, navigate] = useLocation();
  const deleted = (useHistoryState<{ deleted?: Content } | null>() ?? {}).deleted;
  const [recovered, setRecovered] = useState<Content>();
  const change = useChange("POST /content/{contentId}/recover", {
    onDone: (note) => {
      setRecovered(note);
      navigate(here, { replace: true });
    },
    after: () => client.invalidateQueries({ queryKey: campaignKey(campaignId, "notes") }),
  });
  const of = ({ contentId, revision }: Pick<ContentSummary, "contentId" | "revision">) =>
    change.mutate({ params: { contentId }, body: { expectedContentRevision: revision } });
  const busy = change.isPending ? change.variables.params.contentId : undefined;
  return {
    of,
    busy,
    notice: (
      <>
        {change.error && <Problem error={change.error} />}
        {deleted && (
          <Notice
            title={t("gone", { title: noteTitle(deleted) })}
            action={
              <Button
                icon={Undo2}
                disabled={!connected}
                busy={busy === deleted.contentId}
                onClick={() => of(deleted)}
              >
                {t("recover")}
              </Button>
            }
          />
        )}
        {recovered && <Notice tone="ok" title={t("recovered", { title: noteTitle(recovered) })} />}
      </>
    ),
  };
}

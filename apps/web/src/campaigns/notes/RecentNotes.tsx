import type { Content, ContentSummary } from "@sweetroll/contracts";
import { Eye, EyeOff, Plus, Undo2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Ago } from "../../design/Ago.tsx";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Empty, Notice, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { isShared, type NoteAudience, noteAudienceName, useRecentNotes, useReveal } from "./notes.ts";

const t = texts("recentNotes", {
  title: "Notes",
  new: "New",
  all: "All notes",
  none: "No notes yet",
  noneForPlayers: "What your GM shows you is here.",
  untitled: "Note without a title",
  reveal: "Reveal",
  revealOf: "Reveal “{title}” to all players",
  hide: "Hide",
  hideOf: "Hide “{title}” from the players",
  shown: "All players see “{title}” now",
  hidden: "Only GMs see “{title}” now",
  undo: "Undo",
});

/** The last notes, with who sees them. A GM shows one to everyone with one tap. */
export function RecentNotes() {
  const { gm, open, connected, home } = useCampaign();
  const { data: notes, error, refetch } = useRecentNotes();
  const { done, failed, busy, show } = useOneTap();
  return (
    <Section
      title={t("title")}
      aside={
        open && (
          <LinkButton to={`${home}/notes/new`} icon={Plus}>
            {t("new")}
          </LinkButton>
        )
      }
    >
      {error && !notes && <Problem error={error} onRetry={() => void refetch()} />}
      {failed && <Problem error={failed} />}
      {done}
      {notes?.length === 0 && <Empty title={t("none")}>{!gm && t("noneForPlayers")}</Empty>}
      {notes && notes.length > 0 && (
        <List label={t("title")}>
          {notes.map((note) => (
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
      {notes && notes.length > 0 && (
        <LinkButton to={`${home}/notes`} look="quiet">
          {t("all")}
        </LinkButton>
      )}
    </Section>
  );
}

export const noteTitle = ({ title }: Pick<ContentSummary, "title">): string => title.trim() || t("untitled");

export function NoteRow({ note, after }: { note: ContentSummary; after?: ReactNode }) {
  const { gm, home } = useCampaign();
  const { contentId, tags, updatedAt, audience } = note;
  return (
    <Row
      title={noteTitle(note)}
      detail={
        <>
          {[...(gm || audience !== "all_players" ? [noteAudienceName(audience)] : []), ...tags]
            .map((text) => `${text} · `)
            .join("")}
          <Ago at={updatedAt} />
        </>
      }
      open={linkTo(`${home}/notes/${contentId}`)}
      after={after}
    />
  );
}

/** What was shown or hidden last, and how to take that back. */
export function useOneTap() {
  const [last, setLast] = useState<{ note: Content; before: NoteAudience }>();
  const [asked, setAsked] = useState<ContentSummary>();
  const reveal = useReveal((note) => setLast({ note, before: asked?.audience ?? "gm_only" }));
  const show = (note: ContentSummary, audience: NoteAudience) => {
    setLast(undefined);
    setAsked(note);
    reveal.show(note, audience);
  };
  return {
    show,
    failed: reveal.error,
    busy: reveal.isPending ? asked?.contentId : undefined,
    done: last && (
      <Notice
        tone="ok"
        title={t(isShared(last.note) ? "shown" : "hidden", { title: noteTitle(last.note) })}
        action={
          <Button icon={Undo2} onClick={() => show(last.note, last.before)}>
            {t("undo")}
          </Button>
        }
      />
    ),
  };
}

export function OneTap({
  note,
  disabled,
  busy,
  onShow,
}: {
  note: ContentSummary;
  disabled: boolean;
  busy: boolean;
  onShow: (note: ContentSummary, audience: NoteAudience) => void;
}) {
  const shared = isShared(note);
  return (
    <Button
      icon={shared ? EyeOff : Eye}
      disabled={disabled}
      busy={busy}
      aria-label={t(shared ? "hideOf" : "revealOf", { title: noteTitle(note) })}
      onClick={() => onShow(note, shared ? "gm_only" : "all_players")}
    >
      {t(shared ? "hide" : "reveal")}
    </Button>
  );
}

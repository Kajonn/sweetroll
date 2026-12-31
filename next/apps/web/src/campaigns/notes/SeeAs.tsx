import type { Content, ContentSummary } from "@sweetroll/contracts";
import { useState } from "react";
import { useCall } from "../../api/client.ts";
import { Ago } from "../../design/Ago.tsx";
import { SelectField } from "../../design/Field.tsx";
import { List, Row } from "../../design/List.tsx";
import { More } from "../../design/More.tsx";
import { Empty } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { namesOfAll } from "../people.ts";
import styles from "./note.module.css";
import { noteTitle } from "./RecentNotes.tsx";

const t = texts("seeAs", {
  title: "What a player sees",
  notes: "Notes",
  player: "Player",
  noPlayers: "There are no players in the campaign yet",
  noPlayersText: "Invite someone, and see here what they can read.",
  own: "Notes that players write for themselves are not shown to you.",
  none: "This player sees no notes",
  read: "Read it",
});

/** The notes as one of the players reads them, to be sure before something is shown. */
export function SeeAs() {
  const { home, overview } = useCampaign();
  const names = namesOfAll(overview.people);
  const players = overview.people.filter(({ role }) => role === "player");
  const [chosen, setChosen] = useState("");
  const player = players.find(({ userId }) => userId === chosen) ?? players[0];
  return (
    <Below title={t("title")} to={{ name: t("notes"), path: `${home}/notes` }}>
      {player === undefined ? (
        <Empty title={t("noPlayers")}>{t("noPlayersText")}</Empty>
      ) : (
        <>
          <SelectField
            label={t("player")}
            hint={t("own")}
            value={player.userId}
            onChange={(event) => setChosen(event.target.value)}
          >
            {players.map(({ userId }) => (
              <option key={userId} value={userId}>
                {names.get(userId)}
              </option>
            ))}
          </SelectField>
          <Seen key={player.userId} userId={player.userId} />
        </>
      )}
    </Below>
  );
}

/** Asks for the notes, or for one, as another member reads them. */
function useSeen(targetUserId: string, contentId?: string) {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["notes", "seen-by", targetUserId, contentId ?? "all"], async (signal) => {
    const body = { targetUserId, ...(contentId !== undefined && { contentId }) };
    const input = { params: { campaignId }, body };
    return (await call("POST /campaigns/{campaignId}/content-preview", input, { signal })).content;
  });
}

function Seen({ userId }: { userId: string }) {
  const { data, error, refetch } = useSeen(userId);
  if (!data) return error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />;
  const notes = data as ContentSummary[];
  if (notes.length === 0) return <Empty title={t("none")} />;
  return (
    <List label={t("notes")}>
      {notes.map((note) => (
        <SeenNote key={note.contentId} userId={userId} note={note} />
      ))}
    </List>
  );
}

function SeenNote({ userId, note }: { userId: string; note: ContentSummary }) {
  const [asked, setAsked] = useState(false);
  return (
    <Row
      title={noteTitle(note)}
      detail={
        <>
          {note.tags.map((tag) => `${tag} · `).join("")}
          <Ago at={note.updatedAt} />
        </>
      }
    >
      <More label={t("read")} onOpen={() => setAsked(true)}>
        {asked && <SeenText userId={userId} contentId={note.contentId} />}
      </More>
    </Row>
  );
}

function SeenText({ userId, contentId }: { userId: string; contentId: string }) {
  const { data, error, refetch } = useSeen(userId, contentId);
  if (!data) return error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />;
  return <p className={styles.text}>{(data as Content).body}</p>;
}

import { useEffect, useMemo, useState } from "react";
import { LastResult } from "../../characters/sheet/LastResult.tsx";
import { type Result, resultOf, spoken } from "../../characters/sheet/result.ts";
import { SheetProvider } from "../../characters/sheet/SheetContext.ts";
import { Beside, Tray } from "../../characters/sheet/Tray.tsx";
import { Columns, Stack } from "../../design/Frame.tsx";
import { Unseen } from "../../design/Unseen.tsx";
import { useWide } from "../../design/use-wide.ts";
import { texts } from "../../i18n/texts.ts";
import { Part, page } from "../../shell/pages.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { RecentNotes } from "../notes/RecentNotes.tsx";
import type { Board, BoardRow } from "./board.ts";
import { SharedProvider, useBoard, useRowSheet } from "./BoardContext.ts";
import { BoardRows } from "./BoardRows.tsx";
import { GmScreen } from "./GmHead.tsx";
import { LatestRolls } from "./LatestRolls.tsx";
import { applicable, type TableEvent, useLatest } from "./rolls.ts";

const t = texts("session", { ofCharacter: "{name}: {title}" });

/** Rarely needed, and only after an answer of the server. */
const LIVE_MESSAGES = page(() => import("./LiveMessages.tsx"));
/** Draws a picture, which not every campaign has. */
const SCENE = page(() => import("../scenes/SessionScene.tsx"));
const REVIEW = page(() => import("../../characters/Review.tsx"));

const NOTHING: readonly TableEvent[] = [];

/** What a GM needs while they play: everyone's state, the notes and the last rolls. */
export default function Session() {
  const [{ rows, decks, cut, problem }, board] = useBoard();
  const { connected, overview } = useCampaign();
  const { shownSceneId = null, latestSceneId = null } = overview.prepared ?? {};
  const sceneId = shownSceneId ?? latestSceneId;
  const events = useLatest().data?.events ?? NOTHING;
  const wide = useWide();
  const [last, setLast] = useResult(board);
  const [asked, setAsked] = useState<string>();
  const shared = useMemo(() => ({ decks, applicableRolls: applicable(events) }), [decks, events]);
  const rowOfLast = rows?.find(({ characterId }) => characterId === last?.characterId);
  const inReview = rows?.find(({ state }) => state.review !== undefined);
  // A refused change asks by itself, once.
  const review = inReview?.state.review;
  const reviewId = review?.id;
  useEffect(() => setAsked(reviewId), [reviewId]);
  // Any row will do before there is a result: its card loads then.
  const row = rowOfLast ?? rows?.[0];
  const result = row && (
    <ResultOf row={row} result={rowOfLast && last?.result} onClose={() => setLast(undefined)} />
  );
  const main = (
    <>
      {problem && connected && <Problem error={problem} onRetry={() => board?.onBehind()} />}
      {rows === undefined ? (
        !problem && <Loading />
      ) : (
        <BoardRows rows={rows} cut={cut} onReview={() => setAsked(reviewId)} />
      )}
    </>
  );
  const side = (
    <>
      {sceneId && <Part key={sceneId} page={SCENE} sceneId={sceneId} isShown={sceneId === shownSceneId} />}
      <RecentNotes />
      <LatestRolls events={events} />
    </>
  );
  return (
    <GmScreen at="session">
      <SharedProvider value={shared}>
        {wide ? (
          <Columns
            main={main}
            side={
              <>
                <Beside>{result}</Beside>
                {side}
              </>
            }
          />
        ) : (
          <>
            <Stack>
              {main}
              {side}
            </Stack>
            <Tray>{result}</Tray>
          </>
        )}
      </SharedProvider>
      <div role="status">
        <Unseen>{last && spoken(last.result)}</Unseen>
      </div>
      <Part page={LIVE_MESSAGES} events={events} />
      {inReview && review?.refused && (
        <Part
          page={REVIEW}
          queued={review}
          play={inReview.play}
          amongOthers
          open={asked === review.id}
          onRetry={(id) => void inReview.sync.retry(id)}
          onDiscard={(id) => void inReview.sync.discard(id)}
          onClose={() => setAsked(undefined)}
        />
      )}
    </GmScreen>
  );
}

function ResultOf({
  row,
  result,
  onClose,
}: {
  row: BoardRow;
  result: Result | undefined;
  onClose: () => void;
}) {
  const sheet = useRowSheet(row);
  return (
    <SheetProvider value={sheet}>
      <LastResult result={result} onClose={onClose} />
    </SheetProvider>
  );
}

/** The last thing that an action on this board led to, with whose it was. */
function useResult(board: Board | undefined) {
  const [last, setLast] = useState<{ characterId: string; result: Result }>();
  useEffect(
    () =>
      board?.onAnswer(({ characterId, play }, command, answer) => {
        const result = resultOf(play.view, command, answer);
        if (result === undefined) return;
        const title = t("ofCharacter", { name: play.character.name, title: result.title });
        setLast({ characterId, result: { ...result, title } });
      }),
    [board],
  );
  return [last, setLast] as const;
}

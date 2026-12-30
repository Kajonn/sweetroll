import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "wouter";
import { Empty, Portrait } from "../design/Surface.tsx";
import { SyncStatus } from "../design/SyncStatus.tsx";
import { Unseen } from "../design/Unseen.tsx";
import { Views } from "../design/Views.tsx";
import { formatNumber, texts } from "../i18n/texts.ts";
import { useThumbnail } from "../pictures/pictures.ts";
import { outcomeText } from "../rolls/describe.ts";
import { DebugOnly } from "../session/debug.tsx";
import { linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import type { CharacterState, CharacterSync } from "../sync/character-sync.ts";
import { useOnline } from "../sync/online.ts";
import { useCharacter } from "../sync/SyncContext.ts";
import styles from "./Character.module.css";
import { actionTitle } from "./names.ts";
import { Review } from "./Review.tsx";
import { SheetNotices } from "./SheetNotices.tsx";
import { LatestResult, type Result } from "./sheet/LatestResult.tsx";
import { Play } from "./sheet/Play.tsx";
import { type Sheet, SheetProvider } from "./sheet/SheetContext.ts";

const t = texts("character", {
  title: "Character",
  gone: "This character is not here",
  goneText: "It was removed, or you may no longer see it.",
  back: "Go to your characters",
  views: "Views",
  play: "Play",
  manage: "Manage",
  result: "{title}: {total}",
  debug: "Character {id}, revision {revision}, rules {rules}",
});

export default function Character() {
  const { characterId = "" } = useParams<{ characterId: string }>();
  // Another character is another sheet, with nothing left of the one before.
  return <Following key={characterId} characterId={characterId} />;
}

function Following({ characterId }: { characterId: string }) {
  const character = useCharacter(characterId);
  if (character === undefined) return <Loading />;
  const [state, sync] = character;
  if (state.readOnly === "gone")
    return (
      <Screen title={t("title")}>
        <Empty title={t("gone")} action={linkTo("/characters")(t("back"))}>
          {t("goneText")}
        </Empty>
      </Screen>
    );
  if (state.play === undefined)
    return state.problem ? (
      <Screen title={t("title")}>
        <Problem error={state.problem} onRetry={() => void sync.refresh()} />
      </Screen>
    ) : (
      <Loading />
    );
  return <Shown characterId={characterId} state={state} play={state.play} sync={sync} />;
}

function Shown({
  characterId,
  state,
  play,
  sync,
}: {
  characterId: string;
  state: CharacterState;
  play: NonNullable<CharacterState["play"]>;
  sync: CharacterSync;
}) {
  const online = useOnline();
  const [search] = useSearchParams();
  const [result, setResult] = useResult(sync);
  const [asked, setAsked] = useReview(state);
  const { character, view, portrait, campaignName, rules } = play;
  const { colorPreset, componentStyle } = view.presentation ?? { colorPreset: "default" };
  const src = useThumbnail(characterId, { fileId: portrait.portrait?.fileId });
  const connected = online && state.problem?.code !== "unreachable" && state.sync !== "signIn";
  const sheet: Sheet = {
    characterId,
    play,
    editable: state.readOnly === undefined && play.playable,
    connected,
    waiting: state.waiting,
    delayed: state.sync === "pending" || state.sync === "confirming" || state.sync === "signIn",
    run: (command) => void sync.run(command),
  };
  const { sheets } = view;
  const at = sheets.find(({ id }) => id === search.get("sheet"))?.id ?? sheets[0]?.id;
  return (
    <SheetProvider value={sheet}>
      <div className={styles.character} data-color={colorPreset} data-look={componentStyle}>
        <Screen
          title={character.name}
          before={<Portrait name={character.name} src={src} />}
          detail={
            <>
              <span>{[view.entityLabel, campaignName ?? rules.systemName].join(" · ")}</span>
              <SyncStatus state={state.sync} onAct={() => setAsked(true)} />
            </>
          }
        >
          {sheets.length > 1 && (
            <Views
              label={t("views")}
              items={sheets.map(({ id, label }) => ({
                name: label,
                current: id === at,
                link: linkTo(`/characters/${characterId}?sheet=${encodeURIComponent(id)}`),
              }))}
            />
          )}
          <SheetNotices state={state} sync={sync} connected={connected} />
          <Play
            sheetId={at}
            result={result && <LatestResult result={result} onClose={() => setResult(undefined)} />}
          />
          <DebugOnly>
            <p className={styles.debug}>
              {t("debug", {
                id: characterId,
                revision: character.revision,
                rules: character.systemVersionId,
              })}
            </p>
          </DebugOnly>
        </Screen>
        <div role="status">
          <Unseen>{result && spoken(result)}</Unseen>
        </div>
        <Review
          queued={state.review}
          play={play}
          open={asked}
          onRetry={(id) => void sync.retry(id)}
          onDiscard={(id) => void sync.discard(id)}
          onClose={() => setAsked(false)}
        />
      </div>
    </SheetProvider>
  );
}

/** The last thing that an action of this page led to. */
function useResult(sync: CharacterSync) {
  const [result, setResult] = useState<Result>();
  useEffect(
    () =>
      sync.onAnswer((command, { roll, nominal }) => {
        if (command.kind !== "act" && command.kind !== "push") return;
        const { actionId, entryId } = command;
        const view = sync.get().play?.view;
        const title = (view && actionTitle(view, actionId, entryId)) ?? roll?.output ?? "";
        if (roll) setResult({ title, actionId, entryId, roll });
        else if (nominal) setResult({ title, actionId, entryId, said: nominal.output });
      }),
    [sync],
  );
  return [result, setResult] as const;
}

const spoken = ({ title, roll, said }: Result): string => {
  if (roll === undefined) return t("result", { title, total: said });
  const { cards } = roll.breakdown;
  const total = cards
    ? cards.drawn.map(({ label }) => label).join(", ")
    : [formatNumber(roll.total), outcomeText(roll)].filter(Boolean).join(", ");
  return t("result", { title, total });
};

/** A refused change asks by itself, once. */
function useReview({ review }: CharacterState) {
  const [asked, setAsked] = useState(false);
  const id = review?.id;
  useEffect(() => setAsked(id !== undefined), [id]);
  return [asked, setAsked] as const;
}

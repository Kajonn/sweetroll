import type { Scene } from "@sweetroll/contracts";
import {
  Brush,
  CircleDot,
  CloudFog,
  EllipsisVertical,
  Eye,
  Image,
  Maximize,
  MonitorOff,
  MonitorPlay,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import { ApiError } from "../../api/call.ts";
import { Button, IconButton } from "../../design/Button.tsx";
import { Columns } from "../../design/Frame.tsx";
import { Menu } from "../../design/Overlay.tsx";
import { Segments } from "../../design/Segments.tsx";
import { Empty } from "../../design/Surface.tsx";
import { Unseen } from "../../design/Unseen.tsx";
import { texts } from "../../i18n/texts.ts";
import { type Point, placeOn, WHOLE_MAP } from "../../scenes/fog.ts";
import { placed, SceneMap, TokenFace, Tokens, tokenLook } from "../../scenes/SceneMap.tsx";
import { middleOf, panned, showing, type View, WHOLE, zoomed } from "../../scenes/view.ts";
import { Part, page } from "../../shell/pages.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useFogDraft } from "./fog-draft.ts";
import { useGestures } from "./gestures.ts";
import styles from "./scenes.module.css";
import { pictureAddress, useScene, useSceneChanges, useShow } from "./scenes.ts";
import { type NewToken, seenBy, stepOf, useMoves } from "./tokens.ts";

const t = texts("scene", {
  title: "Scene",
  back: "Scenes",
  gone: "This scene is not here",
  shown: "On the displays",
  hidden: "Not on the displays",
  show: "Show",
  showOf: "Show “{name}” on the displays",
  stop: "Stop",
  stopOf: "Stop showing “{name}”",
  more: "More for this scene",
  revealAll: "Reveal everything",
  concealAll: "Conceal everything",
  otherPicture: "Another picture",
  tool: "What you change",
  tokens: "Tokens",
  fog: "Fog",
  map: "Map of {name}",
  mapHelp: "Arrow keys move, plus and minus change the zoom, 0 shows the whole map.",
  closer: "Zoom in",
  further: "Zoom out",
  whole: "Show the whole map",
  seen: "players see it",
  covered: "under the fog",
  gms: "only GMs see it",
  ofToken: "{label}, {state}",
  moved: "{label} is moved",
  placed: "{label} stands on the map",
  revealed: "Revealed",
  concealed: "Covered with fog",
  allRevealed: "Everything is revealed",
  allConcealed: "Everything is under the fog",
});

/** They come after the map, which is what someone opens a scene for. */
const TOKEN_TOOLS = page(() => import("./TokenTools.tsx"));
const FOG_TOOLS = page(() => import("./FogTools.tsx"));
const BEFORE_REVEAL = page(() => import("./RevealAll.tsx"));
const OTHER_PICTURE = page(() => import("./OtherPicture.tsx"));

/** One scene, for the GMs who prepare and run it. */
export default function Editor() {
  const { item: sceneId = "" } = useParams<{ item?: string }>();
  const { home } = useCampaign();
  const { data: scene, error, refetch } = useScene(sceneId);
  if (scene !== undefined) return <Editing key={scene.backgroundFileId} scene={scene} />;
  const gone = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <Below title={t("title")} to={{ name: t("back"), path: `${home}/scenes` }}>
      {!error && <Loading />}
      {gone && <Empty title={t("gone")} />}
      {error && !gone && <Problem error={error} onRetry={() => void refetch()} />}
    </Below>
  );
}

const CLOSER = 1.5;
/** How far one arrow key moves something, as a part of what is seen. */
const STEP = 0.02;

/** What this screen asks for in a window of its own. */
type Asked = "reveal" | "picture";

function Editing({ scene }: { scene: Scene }) {
  const { campaignId, home, open, connected, overview } = useCampaign();
  const { sceneId, name, fog, tokens, backgroundFileId } = scene;
  const { change, busy, error, again } = useSceneChanges(sceneId);
  const shown = useShow();
  const isShown = overview.prepared?.shownSceneId === sceneId;
  const editable = open && connected;

  const [side, setSide] = useState<"tokens" | "fog">("tokens");
  const [view, setView] = useState<View>(WHOLE);
  const [chosen, setChosen] = useState<string>();
  const [placing, setPlacing] = useState<NewToken>();
  /** Where the brush or a new token is over the map. */
  const [cursor, setCursor] = useState<Point>();
  const [asked, setAsked] = useState<Asked>();
  const [said, setSaid] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  const tool = placing ? "place" : side === "fog" ? "paint" : "move";
  const samePicture = (now: Scene) => now.backgroundFileId === backgroundFileId;
  const moves = useMoves({ scene, change, onMoved: ({ label }) => setSaid(t("moved", { label })) });
  const draft = useFogDraft({
    change,
    zoom: view.zoom,
    fits: samePicture,
    onSent: (mode) => setSaid(t(mode === "reveal" ? "revealed" : "concealed")),
  });

  const place = (at: Point) => {
    if (placing === undefined || busy) return;
    void change({
      route: "POST /scenes/{sceneId}/tokens",
      body: { ...placing, ...at },
      fits: samePicture,
      onDone: () => {
        setPlacing(undefined);
        setCursor(undefined);
        setSaid(t("placed", { label: placing.label }));
      },
    });
  };
  const startPlacing = (token: NewToken) => {
    setChosen(undefined);
    setCursor(middleOf(view));
    setPlacing(token);
  };
  const isPlacing = placing !== undefined;
  // Now that nothing lies over the map any more, the keyboard goes on there.
  useEffect(() => {
    if (isPlacing) frame.current?.focus();
  }, [isPlacing]);
  const stopPlacing = () => {
    setPlacing(undefined);
    setCursor(undefined);
  };
  const pick = (tokenId: string) => setChosen((now) => (now === tokenId ? undefined : tokenId));

  const { dragged, stroke, cancel, handlers } = useGestures({
    frame,
    layer,
    tool,
    still: !editable || (busy && tool !== "move"),
    brush: draft.brush,
    room: draft.room,
    view,
    onView: setView,
    placeOf: moves.placeOf,
    onDrop: moves.move,
    onPick: pick,
    onTap: (at) => {
      if (tool === "place") return place(at);
      if (chosen === undefined) return;
      moves.move(chosen, at);
      setChosen(undefined);
    },
    onStroke: draft.add,
    // A token to be placed waits where the mouse left the map.
    onHover: (at) => (at || tool !== "place" ? setCursor(at) : undefined),
  });

  /** On the map itself or on one of its tokens. */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === "+" || key === "=") setView(zoomed(view, CLOSER));
    else if (key === "-") setView(zoomed(view, 1 / CLOSER));
    else if (key === "0") setView(WHOLE);
    else if (key === "Escape") {
      cancel();
      moves.takeBack();
      setChosen(undefined);
      stopPlacing();
    } else if (!(event.target === event.currentTarget ? onMapKey(event) : onTokenKey(event))) return;
    event.preventDefault();
  }
  function onMapKey(event: KeyboardEvent): boolean {
    const by = stepOf(event, STEP / view.zoom);
    if (by && tool === "move") setView(panned(view, { x: -by.x * view.zoom * 5, y: -by.y * view.zoom * 5 }));
    else if (by) {
      const from = cursor ?? middleOf(view);
      const to = placeOn({ x: from.x + by.x, y: from.y + by.y });
      setCursor(to);
      setView(showing(view, to));
    } else if ((event.key === " " || event.key === "Enter") && tool !== "move") {
      const at = placeOn(cursor ?? middleOf(view));
      setCursor(at);
      if (tool === "place") place(at);
      else if (editable && !busy && draft.room > 0) draft.add([{ ...at, r: draft.brush }]);
    } else return false;
    return true;
  }
  function onTokenKey(event: KeyboardEvent): boolean {
    const tokenId = (event.target as HTMLElement).dataset.token;
    const by = stepOf(event, STEP / 2 / view.zoom);
    if (tokenId === undefined) return false;
    if (by && editable) {
      moves.step(tokenId, by);
      const at = moves.placeOf(tokenId);
      if (at) setView(showing(view, at));
    } else if (event.key === "Enter" && moves.stepping) moves.settle();
    else return false;
    return true;
  }

  const drawn = tokens.map((token) => {
    const at = (dragged?.tokenId === token.tokenId ? dragged.to : moves.placeOf(token.tokenId)) ?? token;
    const seen = seenBy(token, at, fog);
    return {
      ...token,
      x: at.x,
      y: at.y,
      seen,
      unseen: seen !== "seen",
      picture: token.imageFileId && pictureAddress(campaignId, token.imageFileId, "small"),
    };
  });

  const map = (
    <>
      {open && (
        <Segments
          label={t("tool")}
          value={side}
          options={[
            { value: "tokens", name: t("tokens"), icon: CircleDot },
            { value: "fog", name: t("fog"), icon: Brush },
          ]}
          onChange={(next) => {
            stopPlacing();
            setChosen(undefined);
            setSide(next);
          }}
        />
      )}
      <SceneMap
        ref={frame}
        layer={layer}
        room="editor"
        data-tool={view.zoom === 1 && tool === "move" ? "look" : tool}
        picture={pictureAddress(campaignId, backgroundFileId, "whole")}
        description={name}
        view={view}
        fog={fog}
        painted={stroke ? [...draft.strokes, stroke] : draft.strokes}
        role="application"
        aria-label={t("map", { name })}
        aria-description={t("mapHelp")}
        tabIndex={0}
        onKeyDown={onKeyDown}
        {...handlers}
        controls={
          <>
            <IconButton
              look="plain"
              icon={ZoomIn}
              label={t("closer")}
              onClick={() => setView(zoomed(view, CLOSER))}
            />
            {view.zoom > 1 && (
              <>
                <IconButton
                  look="plain"
                  icon={ZoomOut}
                  label={t("further")}
                  onClick={() => setView(zoomed(view, 1 / CLOSER))}
                />
                <IconButton look="plain" icon={Maximize} label={t("whole")} onClick={() => setView(WHOLE)} />
              </>
            )}
          </>
        }
      >
        {tool === "move" && editable ? (
          <ul className={styles.tokens} aria-label={t("tokens")}>
            {drawn.map(({ tokenId, label, picture, seen, unseen, ...at }) => (
              <li key={tokenId}>
                <button
                  type="button"
                  data-token={tokenId}
                  className={tokenLook({
                    unseen,
                    chosen: tokenId === chosen || tokenId === dragged?.tokenId,
                  })}
                  style={placed(at)}
                  aria-label={t("ofToken", { label, state: t(seen) })}
                  aria-pressed={tokenId === chosen}
                  // With a pointer the gestures know better whether it was a tap.
                  onClick={(event) => event.detail === 0 && pick(tokenId)}
                  onBlur={moves.settle}
                >
                  <TokenFace label={label} picture={picture} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Tokens label={t("tokens")} tokens={drawn} />
        )}
        {placing && cursor && (
          <div
            className={tokenLook({ unseen: !placing.visible, chosen: true })}
            style={placed({ ...cursor, size: placing.size })}
            data-testid="new-token"
          >
            <TokenFace
              label={placing.label}
              picture={placing.imageFileId && pictureAddress(campaignId, placing.imageFileId, "small")}
            />
          </div>
        )}
        {tool === "paint" && cursor && !stroke && (
          <div className={styles.brush} style={ring(cursor, draft.brush)} />
        )}
      </SceneMap>
    </>
  );

  return (
    <Below
      title={name}
      detail={t(isShown ? "shown" : "hidden")}
      to={{ name: t("back"), path: `${home}/scenes` }}
      actions={
        open && (
          <>
            <Button
              look={isShown ? "plain" : "primary"}
              icon={isShown ? MonitorOff : MonitorPlay}
              aria-label={t(isShown ? "stopOf" : "showOf", { name })}
              disabled={!connected}
              busy={shown.asked !== undefined}
              onClick={() => shown.show(isShown ? null : sceneId)}
            >
              {t(isShown ? "stop" : "show")}
            </Button>
            {connected && (
              <Menu
                label={t("more")}
                icon={EllipsisVertical}
                items={[
                  { label: t("revealAll"), icon: Eye, onSelect: () => setAsked("reveal") },
                  { label: t("concealAll"), icon: CloudFog, onSelect: () => void coverAll("conceal") },
                  { label: t("otherPicture"), icon: Image, onSelect: () => setAsked("picture") },
                ]}
              />
            )}
          </>
        )
      }
    >
      {shown.error && <Problem error={shown.error} />}
      {error != null && <Problem error={error} {...(again && { onRetry: again })} />}
      <Columns
        main={map}
        side={
          open &&
          (side === "fog" ? (
            <Part page={FOG_TOOLS} draft={draft} disabled={!editable} busy={busy} />
          ) : (
            <Part
              page={TOKEN_TOOLS}
              tokens={drawn}
              chosen={chosen}
              onChoose={pick}
              placing={placing}
              onSize={(size) => placing && setPlacing({ ...placing, size })}
              onStopPlacing={stopPlacing}
              onPlace={startPlacing}
              onStep={moves.step}
              onRemove={(token) => {
                setChosen(undefined);
                void change({
                  route: "DELETE /scenes/{sceneId}/tokens/{tokenId}",
                  tokenId: token.tokenId,
                  fits: (now) => now.tokens.some(({ tokenId }) => tokenId === token.tokenId),
                });
              }}
              disabled={!editable}
            />
          ))
        }
      />
      <div role="status">
        <Unseen>{said}</Unseen>
      </div>
      <Part
        page={BEFORE_REVEAL}
        open={asked === "reveal"}
        busy={busy}
        onClose={() => setAsked(undefined)}
        onReveal={() => void coverAll("reveal").then(() => setAsked(undefined))}
      />
      <Part
        page={OTHER_PICTURE}
        open={asked === "picture"}
        now={backgroundFileId}
        busy={busy}
        error={error}
        onClose={() => setAsked(undefined)}
        onChoose={(fileId) =>
          void change({
            route: "PATCH /scenes/{sceneId}",
            body: { backgroundFileId: fileId },
            fits: samePicture,
          })
        }
      />
    </Below>
  );

  function coverAll(mode: "reveal" | "conceal") {
    const stroke = { mode, runs: [WHOLE_MAP] };
    return change({
      route: "POST /scenes/{sceneId}/fog-edits",
      body: { op: stroke },
      stroke,
      fits: samePicture,
      onDone: () => {
        draft.clear();
        setSaid(t(mode === "reveal" ? "allRevealed" : "allConcealed"));
      },
    });
  }
}

/** A dab is as wide as a part of the map's width and as high as the same part of its height. */
const ring = ({ x, y }: Point, r: number): CSSProperties => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
  width: `${r * 200}%`,
  height: `${r * 200}%`,
});

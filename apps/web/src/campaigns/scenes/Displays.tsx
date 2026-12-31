import { Check, KeyRound, MonitorOff, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError } from "../../api/call.ts";
import { useUpdate } from "../../api/change.ts";
import { Button } from "../../design/Button.tsx";
import { Group } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { Empty, Notice, Section } from "../../design/Surface.tsx";
import { formatTime, texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import styles from "./scenes.module.css";
import { type Display, useDisplays, useScenes, useShow } from "./scenes.ts";
import { Thumb } from "./Thumb.tsx";

const t = texts("displays", {
  title: "Displays",
  back: "Scenes",
  detail: "A tablet or a screen that shows the players a scene, and nothing else.",
  connect: "Connect a display",
  open: "On the display, open {address} and enter a code.",
  make: "Make a code",
  another: "Make another code",
  code: "Display code",
  codeText: "It works once, for five minutes.",
  ranOut: "The code ran out",
  tooMany: "Several codes are waiting already",
  tooManyText: "Use one of them, or make another when they have run out.",
  isConnected: "The display is connected",
  shows: "What they show",
  nothing: "Nothing",
  nothingText: "Displays stay dark until you show a scene.",
  choose: "Choose a scene",
  stop: "Stop",
  stopOf: "Stop showing “{name}”",
  connected: "Connected displays",
  none: "No display is connected",
  since: "Since {time}",
  disconnect: "Disconnect",
  disconnectOf: "Disconnect the display from {time}",
});

const CODE_LASTS_MS = 5 * 60_000;

/** The screens at the table: how they connect, what they show, and which there are. */
export default function Displays() {
  const { campaignId, home, open, connected, overview } = useCampaign();
  const { data: displays, error, refetch } = useDisplays();
  const revoke = useUpdate("POST /campaigns/{campaignId}/displays/{displayId}/revoke", {
    touches: [campaignKey(campaignId, "displays"), campaignKey(campaignId, "overview")],
  });
  const shownSceneId = overview.prepared?.shownSceneId ?? null;
  return (
    <Below title={t("title")} detail={t("detail")} to={{ name: t("back"), path: `${home}/scenes` }}>
      {open && displays && <Connect displays={displays} />}
      <Section title={t("shows")}>
        {shownSceneId === null ? (
          <Empty
            title={t("nothing")}
            action={open && <LinkButton to={`${home}/scenes`}>{t("choose")}</LinkButton>}
          >
            {t("nothingText")}
          </Empty>
        ) : (
          <Shown sceneId={shownSceneId} />
        )}
      </Section>
      <Section title={t("connected")}>
        {revoke.error && <Problem error={revoke.error} />}
        {!displays && (error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />)}
        {displays?.length === 0 && <Empty title={t("none")} />}
        {displays && displays.length > 0 && (
          <List label={t("connected")}>
            {displays.map(({ displayId, createdAt }) => {
              const time = formatTime(createdAt);
              return (
                <Row
                  key={displayId}
                  title={t("since", { time })}
                  after={
                    <Button
                      icon={Unplug}
                      aria-label={t("disconnectOf", { time })}
                      disabled={!connected}
                      busy={revoke.isPending && revoke.variables.params.displayId === displayId}
                      onClick={() => revoke.mutate({ params: { campaignId, displayId } })}
                    >
                      {t("disconnect")}
                    </Button>
                  }
                />
              );
            })}
          </List>
        )}
      </Section>
    </Below>
  );
}

function Shown({ sceneId }: { sceneId: string }) {
  const { campaignId, home, open, connected } = useCampaign();
  const { data: scenes, error, refetch } = useScenes();
  const { show, asked, error: failed } = useShow();
  const scene = scenes?.find((one) => one.sceneId === sceneId);
  if (scene === undefined)
    return error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />;
  const { name, backgroundFileId } = scene;
  return (
    <>
      {failed && <Problem error={failed} />}
      <List label={t("shows")}>
        <Row
          title={name}
          before={<Thumb campaignId={campaignId} fileId={backgroundFileId} />}
          open={linkTo(`${home}/scenes/${sceneId}`)}
          after={
            open && (
              <Button
                icon={MonitorOff}
                aria-label={t("stopOf", { name })}
                disabled={!connected}
                busy={asked === null}
                onClick={() => show(null)}
              >
                {t("stop")}
              </Button>
            )
          }
        />
      </List>
    </>
  );
}

/** Makes a code, and says when a display has used it. */
function Connect({ displays }: { displays: readonly Display[] }) {
  const { campaignId, connected } = useCampaign();
  // The display that takes the code is one that was not here before.
  const [made, setMade] = useState<{ code: string; before: ReadonlySet<string> }>();
  const [ranOut, setRanOut] = useState(false);
  const make = useUpdate("POST /campaigns/{campaignId}/display-codes", {
    onDone: ({ code }) => {
      setRanOut(false);
      setMade({ code, before: new Set(displays.map(({ displayId }) => displayId)) });
    },
  });
  const code = made?.code;
  useEffect(() => {
    if (code === undefined) return;
    const timer = setTimeout(() => setRanOut(true), CODE_LASTS_MS);
    return () => clearTimeout(timer);
  }, [code]);
  const isTaken = made !== undefined && displays.some(({ displayId }) => !made.before.has(displayId));
  return (
    <Section title={t("connect")}>
      <p className={styles.address}>{t("open", { address: `${location.host}/display` })}</p>
      {make.error && (isConflict(make.error) ? <TooMany /> : <Problem error={make.error} />)}
      {made && !isTaken && !ranOut && (
        <div role="status">
          <p className={styles.code} role="img" aria-label={`${t("code")}: ${[...made.code].join(" ")}`}>
            {grouped(made.code)}
          </p>
          <p>{t("codeText")}</p>
        </div>
      )}
      {isTaken && <Notice tone="ok" icon={Check} title={t("isConnected")} />}
      {made && !isTaken && ranOut && <Notice title={t("ranOut")} />}
      <Group>
        <Button
          look={made && !isTaken && !ranOut ? "plain" : "primary"}
          icon={KeyRound}
          disabled={!connected}
          busy={make.isPending}
          onClick={() => make.mutate({ params: { campaignId } })}
        >
          {t(made ? "another" : "make")}
        </Button>
      </Group>
    </Section>
  );
}

const isConflict = (error: unknown) => error instanceof ApiError && error.code === "conflict";
const TooMany = () => (
  <Notice tone="warn" title={t("tooMany")} urgent>
    {t("tooManyText")}
  </Notice>
);

/** Easier to read from one screen and type on another. */
const grouped = (code: string) => code.replace(/(.{4})(?=.)/g, "$1 ");

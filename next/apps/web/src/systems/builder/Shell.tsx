import {
  Backpack,
  Dices,
  EllipsisVertical,
  Info,
  LayoutList,
  ListPlus,
  Redo2,
  Smartphone,
  TriangleAlert,
  Undo2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode, Suspense, useState } from "react";
import { useParams } from "wouter";
import { Button, IconButton } from "../../design/Button.tsx";
import { Stack } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog, Menu, type MenuItem } from "../../design/Overlay.tsx";
import { SyncStatus } from "../../design/SyncStatus.tsx";
import { useWide } from "../../design/use-wide.ts";
import { Views } from "../../design/Views.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { type Page, Part, page, Show } from "../../shell/pages.ts";
import { Loading, Screen } from "../../shell/Screen.tsx";
import type { Draft, DraftState } from "../draft/draft.ts";
import type { Preview as PreviewPanel } from "../preview/Preview.tsx";
import type { PublishProps } from "../PublishDialog.tsx";
import { type Builder, BuilderProvider } from "./BuilderContext.ts";
import styles from "./builder.module.css";
import { AREAS, type Area, areaNames, type Finding, findingsOf } from "./places.ts";

const t = texts("builder", {
  first: "Draft, nothing is published yet",
  after: "Draft after {version}",
  areas: "Parts of the system",
  areasOfExtension: "Parts of the extension",
  undo: "Undo",
  redo: "Do it again",
  problems: { one: "{count} problem", other: "{count} problems" },
  problemsTitle: "What is wrong with the draft",
  problemsText: "The draft is saved as it is. A version can be published when these are corrected.",
  refusedText: "The draft cannot be saved like this. Correct it, or undo your last change.",
  publish: "Publish",
  preview: "Preview the sheet",
  more: "More for {name}",
  conflict: "The draft was changed somewhere else",
  conflictText:
    "What you did here is not saved. Choose which draft goes on. You can undo afterwards to get this one back.",
  mine: "Keep what is here",
  theirs: "Take the other one",
});

const PUBLISH = page(() => import("../PublishDialog.tsx"));
const PAGES: Record<Area, { icon: LucideIcon; page: Page }> = {
  basics: { icon: Info, page: page(() => import("./areas/Basics.tsx")) },
  attributes: { icon: ListPlus, page: page(() => import("./areas/Attributes.tsx")) },
  dice: { icon: Dices, page: page(() => import("./areas/Dice.tsx")) },
  items: { icon: Backpack, page: page(() => import("./areas/Items.tsx")) },
  sheet: { icon: LayoutList, page: page(() => import("./areas/Sheet.tsx")) },
  advanced: { icon: Wrench, page: page(() => import("./areas/Advanced.tsx")) },
};
/** Draws a sheet, so it is as large as one, and comes after the editor. */
const PREVIEW = page<Parameters<typeof PreviewPanel>[0]>(async () => ({
  default: (await import("../preview/Preview.tsx")).Preview,
}));

/** From here on the preview stands beside the editor. */
const PREVIEW_FROM = 1024;

type Shown = {
  readonly builder: Builder;
  readonly state: DraftState<object>;
  readonly draft: Pick<Draft<object>, "undo" | "redo" | "keepMine" | "flush">;
  /** The parts that can be edited here. */
  readonly areas?: readonly Area[];
  readonly latest: string | undefined;
  /** Where it belongs, for what is not in the list of systems. */
  readonly before?: ReactNode;
  readonly menu: readonly MenuItem[];
  /** What stands above the editor, such as what came of a choice in the menu. */
  readonly notices?: ReactNode;
  /** The draft can be published. */
  readonly active: boolean;
  readonly preview: Omit<Parameters<typeof PreviewPanel>[0], "alone">;
  onPublish: PublishProps["onPublish"];
  /** What someone can do with a new version. */
  next?: PublishProps["next"];
  /** Reads the draft of the other place. */
  onTakeTheirs(): Promise<void>;
};

/** What stands around every part of the builder: its state, its parts, its problems and the preview. */
export function Shell({
  builder,
  state,
  draft,
  areas = AREAS,
  latest,
  before,
  menu,
  notices,
  active,
  preview,
  onPublish,
  next,
  onTakeTheirs,
}: Shown) {
  const { area: address = "" } = useParams<{ area?: string }>();
  const wide = useWide(PREVIEW_FROM);
  // Everything stands in one row, also on a small phone.
  const roomy = useWide(480);
  const redo = { label: t("redo"), icon: Redo2, onSelect: () => draft.redo() };
  const area = areas.find((name) => name === address) ?? areas[0] ?? "basics";
  const [last, setLast] = useState(area);
  if (address !== "preview" && last !== area) setLast(area);
  const [asked, setAsked] = useState<"problems" | "publish">();
  const { home, document, findings } = builder;
  const { name } = document.metadata;
  const areasLabel = t(builder.extension ? "areasOfExtension" : "areas");
  const refused = state.refusal ? findingsOf(document, refusedParts(state)) : [];
  const problems = state.status === "correction" ? refused : findings;

  if (address === "preview")
    return (
      <BuilderProvider value={builder}>
        <Part page={PREVIEW} meanwhile={<Loading />} {...preview} back={`${home}/${last}`} />
      </BuilderProvider>
    );
  const { icon: _, page: shown } = PAGES[area];
  return (
    <BuilderProvider value={builder}>
      <Screen
        title={name}
        before={before}
        detail={
          <>
            <span>{latest === undefined ? t("first") : t("after", { version: latest })}</span>
            <SyncStatus
              state={state.status}
              {...(state.status === "correction" && { onAct: () => setAsked("problems") })}
            />
          </>
        }
        actions={
          <>
            <IconButton icon={Undo2} label={t("undo")} disabled={!state.undo} onClick={() => draft.undo()} />
            {roomy && (
              <IconButton
                icon={Redo2}
                label={t("redo")}
                disabled={!state.redo}
                onClick={() => draft.redo()}
              />
            )}
            {problems.length > 0 && (
              <Button {...(roomy && { icon: TriangleAlert })} onClick={() => setAsked("problems")}>
                {t("problems", { count: problems.length })}
              </Button>
            )}
            {active && (
              <Button
                look="primary"
                onClick={() => setAsked(problems.some(({ minor }) => !minor) ? "problems" : "publish")}
              >
                {t("publish")}
              </Button>
            )}
            <Menu
              label={t("more", { name })}
              icon={EllipsisVertical}
              items={[...(!roomy && state.redo ? [redo] : []), ...menu]}
            />
          </>
        }
      >
        {notices}
        <div className={styles.narrow}>
          <Views
            label={areasLabel}
            items={areas.map((name) => ({
              name: areaNames(name),
              current: name === area,
              link: linkTo(`${home}/${name}`),
            }))}
          />
        </div>
        <div className={styles.builder}>
          <nav className={styles.areas} aria-label={areasLabel}>
            <ul>
              {areas.map((name) => {
                const { icon: Icon } = PAGES[name];
                return (
                  <li key={name}>
                    {linkTo(`${home}/${name}`)(
                      <>
                        <Icon size={20} aria-hidden />
                        {areaNames(name)}
                      </>,
                      name === area,
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
          <Stack>
            <Suspense fallback={<Loading />}>
              <Show key={area} page={shown} />
            </Suspense>
            <div className={styles.narrow}>
              <LinkButton to={`${home}/preview`} icon={Smartphone}>
                {t("preview")}
              </LinkButton>
            </div>
          </Stack>
          {wide && <Part page={PREVIEW} meanwhile={<Loading />} {...preview} />}
        </div>
      </Screen>
      <Problems
        open={asked === "problems"}
        findings={problems}
        text={t(state.status === "correction" ? "refusedText" : "problemsText")}
        home={home}
        onClose={() => setAsked(undefined)}
      />
      <Part
        page={PUBLISH}
        name={name}
        latest={latest}
        open={asked === "publish"}
        onPublish={onPublish}
        onClose={() => setAsked(undefined)}
        {...(next && { next })}
      />
      <Conflict open={state.status === "review"} onMine={() => draft.keepMine()} onTheirs={onTakeTheirs} />
    </BuilderProvider>
  );
}

/** A document of the wrong shape comes back with what is wrong with it, or at least with a reason. */
function refusedParts({ refusal }: DraftState<object>) {
  const { diagnostics } = (refusal?.details ?? {}) as { diagnostics?: { path: string; message: string }[] };
  return diagnostics ?? [{ path: "", message: refusal?.message ?? "" }];
}

function Problems({
  open,
  findings,
  text,
  home,
  onClose,
}: {
  open: boolean;
  findings: readonly Finding[];
  text: string;
  home: string;
  onClose: () => void;
}) {
  return (
    <Dialog title={t("problemsTitle")} open={open} onClose={onClose}>
      <p>{text}</p>
      {/* Any of the links goes to where it is corrected. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a link makes a click of the Enter key. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the links inside are what is pressed. */}
      <div onClick={(event) => (event.target as Element).closest("a") && onClose()}>
        <List label={t("problemsTitle")}>
          {findings.map(({ about, message, to }) => (
            <Row
              key={`${to} ${message}`}
              title={about}
              detail={<span className={styles.message}>{message}</span>}
              open={(content, className) => linkTo(`${home}/${to}`)(content, className)}
            />
          ))}
        </List>
      </div>
    </Dialog>
  );
}

/** Two devices changed the draft. Only a person knows which of the two goes on. */
function Conflict({
  open,
  onMine,
  onTheirs,
}: {
  open: boolean;
  onMine: () => void;
  onTheirs: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [away, setAway] = useState(false);
  return (
    <Dialog
      title={t("conflict")}
      open={open && !away}
      onClose={() => setAway(open)}
      actions={
        <>
          <Button onClick={onMine}>{t("mine")}</Button>
          <Button
            look="primary"
            busy={busy}
            onClick={() => {
              setBusy(true);
              void onTheirs().finally(() => setBusy(false));
            }}
          >
            {t("theirs")}
          </Button>
        </>
      }
    >
      <p>{t("conflictText")}</p>
    </Dialog>
  );
}

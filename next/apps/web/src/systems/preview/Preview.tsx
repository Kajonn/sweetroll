import { ArrowLeft, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CallProvider } from "../../api/client.ts";
import { LastResult } from "../../characters/sheet/LastResult.tsx";
import { type Sheet, SheetProvider } from "../../characters/sheet/SheetContext.ts";
import { SheetSection } from "../../characters/sheet/SheetSection.tsx";
import { Button } from "../../design/Button.tsx";
import { Group } from "../../design/Frame.tsx";
import { SelectField } from "../../design/Field.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { IconLink } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading, Screen } from "../../shell/Screen.tsx";
import { keepNothing, StoreProvider } from "../../sync/SyncContext.ts";
import styles from "../builder/builder.module.css";
import { characterOf, type Rules, sampleCall } from "./character.ts";
import { type Ask, SamplePlayer } from "./player.ts";

const t = texts("preview", {
  title: "Preview",
  back: "Back to the builder",
  detail: "Try the sheet of {name}. Nothing here is kept.",
  kind: "Kind of character",
  ready: "Start as",
  scratch: "An empty sheet",
  sheet: "Sheet",
  again: "Start again",
  nothing: "There is nothing to preview yet",
  nothingText: "Add a kind of character under Attributes.",
  notYet: "The draft cannot be played yet",
  before: "The preview is from before the last changes",
  beforeText: "The sheet follows when the problems of the draft are corrected.",
});

type Props = Rules & {
  /** Plays the draft on the server. The same function goes on with the same character. */
  ask: Ask;
  /** The saved draft that is shown. */
  revision: number;
  /** The draft can be played: nothing is wrong with it. */
  valid: boolean;
  /** Where to go back to, when this is a screen of its own. */
  back?: string;
};

/** The sheet of a sample character on the draft, to be used like a real one. */
export function Preview({ ask, revision, valid, back, id, document, base }: Props) {
  const player = SamplePlayer.for(ask);
  const state = useSyncExternalStore(player.subscribe, player.get);
  const { played, result, refusal, busy, who } = state;
  const isEmpty = document.entities.length === 0;
  useEffect(() => {
    if (valid && !isEmpty) player.follow(revision);
  }, [player, revision, valid, isEmpty]);
  const [sheetId, setSheetId] = useState<string>();
  const rules = useMemo(() => ({ id, document, base }), [id, document, base]);
  const call = useMemo(() => sampleCall(rules, player), [rules, player]);

  const inside = () => {
    if (isEmpty) return <Empty title={t("nothing")}>{t("nothingText")}</Empty>;
    const problem = refusal && valid && <Problem error={refusal} onRetry={() => player.retry()} />;
    if (played === undefined) {
      if (valid) return problem || <Loading />;
      return (
        <Notice tone="warn" title={t("notYet")}>
          {t("beforeText")}
        </Notice>
      );
    }
    const { view, entityId } = played;
    const { sheets, presentation } = view;
    const sheet = sheets.find((one) => one.id === sheetId) ?? sheets[0];
    const entity = document.entities.find((one) => one.id === entityId);
    const ready = document.referenceData.find((table) => table.id === entity?.presetsFrom)?.records ?? [];
    const context: Sheet = {
      characterId: id,
      play: characterOf(rules, played, state),
      editable: true,
      connected: true,
      waiting: [],
      delayed: false,
      ready: !busy,
      run: (command) => player.run(command),
      refresh: async () => {},
    };
    return (
      <CallProvider value={call}>
        <StoreProvider value={keepNothing}>
          <SheetProvider value={context}>
            {!valid && (
              <Notice tone="warn" title={t("before")}>
                {t("beforeText")}
              </Notice>
            )}
            {problem}
            <div
              className={styles.preview}
              data-color={presentation?.colorPreset ?? "default"}
              data-look={presentation?.componentStyle}
            >
              {sheet?.sections.map((section) => (
                <SheetSection key={section.id} section={section} />
              ))}
              <div className={styles.result}>
                <LastResult result={result} onClose={() => player.closeResult()} />
              </div>
            </div>
            {document.entities.length > 1 && (
              <SelectField
                label={t("kind")}
                value={entityId}
                onChange={(event) => player.start({ entityId: event.target.value })}
              >
                {document.entities.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </SelectField>
            )}
            {sheets.length > 1 && (
              <SelectField
                label={t("sheet")}
                value={sheet?.id}
                onChange={(event) => setSheetId(event.target.value)}
              >
                {sheets.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </SelectField>
            )}
            {ready.length > 0 && (
              <SelectField
                label={t("ready")}
                value={who.presetId ?? ""}
                onChange={(event) => {
                  const presetId = event.target.value;
                  player.start({ entityId, ...(presetId !== "" && { presetId }) });
                }}
              >
                <option value="">{t("scratch")}</option>
                {ready.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </SelectField>
            )}
            <Group>
              <Button icon={RotateCcw} onClick={() => player.start()}>
                {t("again")}
              </Button>
            </Group>
          </SheetProvider>
        </StoreProvider>
      </CallProvider>
    );
  };
  if (back !== undefined)
    return (
      <Screen
        title={t("title")}
        detail={t("detail", { name: document.metadata.name })}
        before={<IconLink to={back} label={t("back")} icon={ArrowLeft} />}
      >
        {inside()}
      </Screen>
    );
  return (
    <section className={`${styles.phone} ${styles.preview}`} aria-label={t("title")}>
      {inside()}
    </section>
  );
}

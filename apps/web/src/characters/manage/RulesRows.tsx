import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCall } from "../../api/client.ts";
import { List, Row } from "../../design/List.tsx";
import { Badge, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import { type Sheet, useSheet } from "../sheet/SheetContext.ts";
import styles from "./manage.module.css";
import { useTables } from "./tables.ts";

const t = texts("rulesRows", {
  title: "Rules",
  rules: "Rules and extensions",
  newer: "{version} is out",
  byCampaign: "The campaign decides which version and which extensions its characters use.",
  texts: "Rules texts",
  tables: { one: "{count} table: {names}", other: "{count} tables: {names}" },
});

/** Only someone's own character outside a campaign can move to other rules. */
export const canMove = ({ play }: Pick<Sheet, "play">): boolean =>
  play.rights.own && play.playable && play.character.campaign === null;

export function useRulesOptions() {
  const sheet = useSheet();
  const call = useCall();
  const { characterId, connected, play } = sheet;
  const { systemVersionId, extensions } = play.character;
  return useQuery({
    // Other rules have other options.
    queryKey: ["composition-options", characterId, systemVersionId, extensions],
    queryFn: ({ signal }) =>
      call("GET /characters/{characterId}/composition-options", { params: { characterId } }, { signal }),
    enabled: canMove(sheet) && connected,
    // The list stays in place while the one for the new rules is read.
    placeholderData: keepPreviousData,
  });
}

/** What the character is built on, and where that can be read and changed. */
export function RulesRows() {
  const sheet = useSheet();
  const { characterId, play } = sheet;
  const { systemName, semanticVersion, extensions } = play.rules;
  const options = useRulesOptions();
  const { data: tables = [] } = useTables();
  const newest = options.data?.systemUpgrades[0]?.semanticVersion;
  const built = [{ name: systemName, semanticVersion }, ...extensions];
  return (
    <Section title={t("title")}>
      <List label={t("title")}>
        <Row
          title={t("rules")}
          detail={built.map((part) => `${part.name} ${part.semanticVersion}`).join(" · ")}
          mark={newest !== undefined && <Badge>{t("newer", { version: newest })}</Badge>}
          {...(canMove(sheet) && { open: linkTo(`/characters/${characterId}/rules`) })}
        >
          {play.character.campaign && <p className={styles.quiet}>{t("byCampaign")}</p>}
        </Row>
        {tables.length > 0 && (
          <Row
            title={t("texts")}
            detail={t("tables", {
              count: tables.length,
              names: tables.map(({ label }) => label).join(", "),
            })}
            open={linkTo(`/characters/${characterId}/texts`)}
          />
        )}
      </List>
    </Section>
  );
}

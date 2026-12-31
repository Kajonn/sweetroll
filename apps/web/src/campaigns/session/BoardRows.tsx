import { Plus } from "lucide-react";
import { memo, useState } from "react";
import { Actions } from "../../characters/sheet/Actions.tsx";
import { ResourceBlock } from "../../characters/sheet/ResourceBlock.tsx";
import { SheetProvider } from "../../characters/sheet/SheetContext.ts";
import { actionTitle } from "../../characters/titles.ts";
import { TextField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { More } from "../../design/More.tsx";
import { Empty, Notice, Portrait, Section } from "../../design/Surface.tsx";
import { SyncStatus } from "../../design/SyncStatus.tsx";
import { texts } from "../../i18n/texts.ts";
import { useThumbnail } from "../../pictures/pictures.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { nameIn } from "../people.ts";
import type { BoardRow } from "./board.ts";
import { useRowSheet } from "./BoardContext.ts";
import { factsOf, resourcesOf, rollsOf } from "./summary.ts";

const t = texts("board", {
  party: "Party",
  find: "Find a character",
  notFound: "No character has this name",
  add: "Add",
  none: "Nobody is here yet",
  noneText: "Invite your players, or add the first character yourself.",
  moreRolls: "More rolls",
  rolls: "Rolls",
  more: "More values",
  cut: "There are more characters than this list shows",
  cutText: "Archive the ones that you do not play with.",
});

/** From here on a search helps more than it takes room. */
const MANY = 12;

/** The characters of the campaign: who is played by someone first, then the others by what they are. */
export function BoardRows({
  rows,
  cut,
  onReview,
}: {
  rows: readonly BoardRow[];
  cut: boolean;
  onReview: (characterId: string) => void;
}) {
  const { home, open } = useCampaign();
  const [text, setText] = useState("");
  const wanted = text.trim().toLocaleLowerCase();
  const found = rows.filter(({ play }) => play.character.name.toLocaleLowerCase().includes(wanted));
  const party = found
    .filter(isPlayed)
    .sort((a, b) => a.play.character.name.localeCompare(b.play.character.name));
  const others = found.filter((row) => !isPlayed(row));
  const kinds = [...new Set(others.map(kindOf))];
  if (rows.length === 0)
    return (
      <Empty
        title={t("none")}
        action={
          open && (
            <LinkButton to={`${home}/characters/new`} icon={Plus}>
              {t("add")}
            </LinkButton>
          )
        }
      >
        {t("noneText")}
      </Empty>
    );
  return (
    <>
      {cut && (
        <Notice tone="warn" title={t("cut")}>
          {t("cutText")}
        </Notice>
      )}
      {rows.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {found.length === 0 && <Empty title={t("notFound")} />}
      {party.length > 0 && (
        <Section title={t("party")}>
          <List label={t("party")}>
            {party.map((row) => (
              <CharacterRow key={row.characterId} row={row} played onReview={onReview} />
            ))}
          </List>
        </Section>
      )}
      {kinds.map((kind) => (
        <Section
          key={kind}
          title={kind}
          aside={
            open && (
              <LinkButton to={`${home}/characters/new?kind=${encodeURIComponent(kind)}`} icon={Plus}>
                {t("add")}
              </LinkButton>
            )
          }
        >
          <List label={kind}>
            {others
              .filter((row) => kindOf(row) === kind)
              .map((row) => (
                <CharacterRow key={row.characterId} row={row} onReview={onReview} />
              ))}
          </List>
        </Section>
      ))}
    </>
  );
}

const kindOf = ({ play }: BoardRow): string => play.view.entityLabel;
const isPlayed = ({ play }: BoardRow): boolean => (play.character.campaign?.controllers.length ?? 0) > 0;

/** So many stand on the board at once. The others are behind a line. */
const RESOURCES = 6;
const ROLLS = 4;
/** A row says something only when more than this moment is at stake. */
const TELLS: ReadonlySet<string> = new Set(["pending", "confirming", "review", "signIn"]);

const CharacterRow = memo(function CharacterRow({
  row,
  played = false,
  onReview,
}: {
  row: BoardRow;
  /** Someone at the table plays it, and rolls for it themselves. */
  played?: boolean;
  onReview: (characterId: string) => void;
}) {
  const { overview } = useCampaign();
  const sheet = useRowSheet(row);
  const { characterId, play, state } = row;
  const { character, view, portrait } = play;
  const src = useThumbnail(characterId, { fileId: portrait.portrait?.fileId });
  const players = character.campaign?.controllers.map((userId) => nameIn(overview, userId)) ?? [];
  const resources = resourcesOf(view);
  const rolls = rollsOf(view).map((action) => ({
    ...action,
    label: actionTitle(view, action.actionId, action.entryId) ?? action.label,
  }));
  const shown = played ? [] : rolls.slice(0, ROLLS);
  const others = rolls.slice(shown.length);
  return (
    <SheetProvider value={sheet}>
      <Row
        title={character.name}
        detail={[players.join(", "), ...factsOf(view)].filter(Boolean).join(" · ")}
        before={<Portrait name={character.name} src={src} size="s" />}
        mark={TELLS.has(state.sync) && <SyncStatus state={state.sync} onAct={() => onReview(characterId)} />}
        open={linkTo(`/characters/${characterId}`)}
      >
        <Resources of={resources.slice(0, RESOURCES)} />
        {resources.length > RESOURCES && (
          <More label={t("more")}>
            <Resources of={resources.slice(RESOURCES)} />
          </More>
        )}
        {shown.length > 0 && <Actions actions={shown} />}
        {others.length > 0 && (
          <More label={t(played ? "rolls" : "moreRolls")}>
            <Actions actions={others} />
          </More>
        )}
      </Row>
    </SheetProvider>
  );
});

const Resources = ({ of }: { of: ReturnType<typeof resourcesOf> }) =>
  of.length === 0 ? null : (
    <Group>
      {of.map((resource) => (
        <ResourceBlock key={resource.resourceId} resource={resource} dense />
      ))}
    </Group>
  );

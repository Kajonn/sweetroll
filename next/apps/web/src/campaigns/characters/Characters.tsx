import { Plus, UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { Redirect, useParams } from "wouter";
import { Button } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { List, Row } from "../../design/List.tsx";
import { Empty, Portrait, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { useThumbnail } from "../../pictures/pictures.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { nameIn } from "../people.ts";
import { BringIn } from "./BringIn.tsx";
import { type Listed, useCampaignCharacters, useKinds } from "./characters.ts";
import { NewCharacter } from "./NewCharacter.tsx";
import { WhoPlays } from "./WhoPlays.tsx";

const t = texts("campaignCharacters", {
  title: "Characters",
  new: "New",
  bringIn: "Bring in one of yours",
  find: "Find a character",
  notFound: "No character has this name",
  none: "There are no characters yet",
  noneText: "Make the first one, or invite your players to make theirs.",
  party: "Party",
  others: "Others",
  archived: "Archived",
  nobody: "Nobody plays it",
  offered: "offered to {names}",
  whoPlays: "Who plays it",
  whoPlaysOf: "Who plays it: {name}",
});

/** The characters of a campaign, with who plays them. */
export default function Characters() {
  const { item } = useParams<{ item?: string }>();
  const { gm, home } = useCampaign();
  if (item === "new") return <NewCharacter />;
  if (item === "bring-in") return <BringIn />;
  // A player finds their own characters where the campaign opens.
  return gm && item === undefined ? <AllCharacters /> : <Redirect to={home} replace />;
}

/** From here on a search helps more than it takes room. */
const MANY = 12;

function AllCharacters() {
  const { home, open } = useCampaign();
  const { data: all, error, refetch } = useCampaignCharacters();
  const kinds = useKinds().data;
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<Listed>();
  const wanted = text.trim().toLocaleLowerCase();
  const found = (all ?? [])
    .filter(({ name }) => name.toLocaleLowerCase().includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
  const parts = partsOf(found, new Map(kinds?.map(({ id, label }) => [id, label])));
  return (
    <Below
      title={t("title")}
      actions={
        open && (
          <>
            <LinkButton to={`${home}/characters/new`} look="primary" icon={Plus}>
              {t("new")}
            </LinkButton>
            <LinkButton to={`${home}/characters/bring-in`} icon={UserRoundPlus}>
              {t("bringIn")}
            </LinkButton>
          </>
        )
      }
    >
      {error && !all && <Problem error={error} onRetry={() => void refetch()} />}
      {!all && !error && <Loading />}
      {all?.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {all && all.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {all && all.length > 0 && found.length === 0 && <Empty title={t("notFound")} />}
      {parts.map(({ title, characters }) => (
        <Section key={title} title={title}>
          <List label={title}>
            {characters.map((one) => (
              <CharacterRow key={one.characterId} character={one} onAsk={() => setAsked(one)} />
            ))}
          </List>
        </Section>
      ))}
      <WhoPlays
        key={asked?.characterId}
        character={all?.find((one) => one.characterId === asked?.characterId)}
        onClose={() => setAsked(undefined)}
      />
    </Below>
  );
}

/** Who is played stands first, then the others by what they are, and at the end what is put away. */
function partsOf(characters: readonly Listed[], kinds: ReadonlyMap<string, string>) {
  const parts = new Map<string, Listed[]>([[t("party"), []]]);
  const put = (title: string, one: Listed) => parts.set(title, [...(parts.get(title) ?? []), one]);
  const isHere = ({ lifecycle }: Listed) => lifecycle === "active";
  for (const one of characters.filter(isHere))
    put(one.controllers.length > 0 ? t("party") : (kinds.get(one.entityDefinitionId) ?? t("others")), one);
  for (const one of characters.filter((one) => !isHere(one))) put(t("archived"), one);
  return [...parts]
    .map(([title, characters]) => ({ title, characters }))
    .filter(({ characters }) => characters.length > 0);
}

function CharacterRow({ character, onAsk }: { character: Listed; onAsk: () => void }) {
  const { overview, open, connected } = useCampaign();
  const { characterId, name, controllers, offeredTo, portraitFileId, lifecycle } = character;
  const src = useThumbnail(characterId, { fileId: portraitFileId ?? undefined });
  const named = (people: readonly string[]) => people.map((userId) => nameIn(overview, userId)).join(", ");
  return (
    <Row
      title={name}
      detail={[
        controllers.length > 0 ? named(controllers) : t("nobody"),
        ...(offeredTo.length > 0 ? [t("offered", { names: named(offeredTo) })] : []),
      ].join(" · ")}
      before={<Portrait name={name} src={src} size="s" />}
      open={linkTo(`/characters/${characterId}`)}
      after={
        open &&
        lifecycle === "active" && (
          <Button disabled={!connected} aria-label={t("whoPlaysOf", { name })} onClick={onAsk}>
            {t("whoPlays")}
          </Button>
        )
      }
    />
  );
}

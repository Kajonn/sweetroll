import type { CharacterMutation, LibraryCharacter } from "@sweetroll/contracts";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Copy,
  EllipsisVertical,
  History,
  Plus,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "wouter";
import { useChange } from "../api/change.ts";
import { Ago } from "../design/Ago.tsx";
import { Button } from "../design/Button.tsx";
import { TextField } from "../design/Field.tsx";
import { List, Row } from "../design/List.tsx";
import { Menu, type MenuItem } from "../design/Overlay.tsx";
import { Badge, Empty, Notice, Portrait, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { useThumbnail } from "../pictures/pictures.ts";
import { IconLink, LinkButton, linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { LIBRARY, useLibrary, useUnsent } from "./library.ts";

const t = texts("library", {
  title: "Characters",
  archivedTitle: "Archived characters",
  new: "New",
  find: "Find a character",
  inCampaigns: "In campaigns",
  alone: "Not in a campaign",
  showArchived: "Show archived characters",
  showActive: "Back to your characters",
  activity: "Activity of your characters",
  none: "You have no characters yet",
  noneText: "Make one on a starter system, or on rules of your own.",
  noneArchived: "Nothing is archived",
  notFound: "No character has this name",
  more: "More for {name}",
  duplicate: "Duplicate",
  archive: "Archive",
  recover: "Recover",
  archived: "{name} is archived",
  recovered: "{name} is back with your characters",
  duplicated: "{name} has a copy",
  openCopy: "Open the copy",
  undo: "Undo",
  waiting: "Not sent yet",
  campaignArchived: "Campaign archived",
});

const ARCHIVED = "/characters?show=archived";

/** The characters that someone plays, their own and those in campaigns. */
export default function Library() {
  const [search] = useSearchParams();
  const archived = search.get("show") === "archived";
  // The two lists have their own search and their own last change.
  return <Shelf key={String(archived)} archived={archived} />;
}

function Shelf({ archived }: { archived: boolean }) {
  const { data: characters, error, refetch } = useLibrary(archived ? "archived" : "active");
  const { data: unsent = [] } = useUnsent();
  const [text, setText] = useState("");
  const { act, done, failed } = useActions();

  const wanted = text.trim().toLocaleLowerCase();
  const found = (characters ?? []).filter(({ name }) => name.toLocaleLowerCase().includes(wanted));
  const groups = [
    { title: t("inCampaigns"), shown: found.filter(({ campaign }) => campaign !== null) },
    { title: t("alone"), shown: found.filter(({ campaign }) => campaign === null) },
  ].filter(({ shown }) => shown.length > 0);

  return (
    <Screen
      title={t(archived ? "archivedTitle" : "title")}
      actions={
        !archived && (
          <>
            <IconLink to="/characters/activity" label={t("activity")} icon={History} />
            <LinkButton to="/characters/new" look="primary" icon={Plus}>
              {t("new")}
            </LinkButton>
          </>
        )
      }
    >
      {done}
      {failed && <Problem error={failed} />}
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {characters === undefined && !error && <Loading />}
      {characters?.length === 0 &&
        (archived ? <Empty title={t("noneArchived")} /> : <Empty title={t("none")}>{t("noneText")}</Empty>)}
      {characters !== undefined && characters.length > 0 && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {wanted !== "" && found.length === 0 && <Empty title={t("notFound")} />}
      {groups.map(({ title, shown }) => (
        <Section key={title} title={title}>
          <List label={title}>
            {shown.map((character) => (
              <CharacterRow
                key={character.characterId}
                character={character}
                waits={unsent.includes(character.characterId)}
                onAct={act}
              />
            ))}
          </List>
        </Section>
      ))}
      <LinkButton to={archived ? "/characters" : ARCHIVED} look="quiet" icon={archived ? ArrowLeft : Archive}>
        {t(archived ? "showActive" : "showArchived")}
      </LinkButton>
    </Screen>
  );
}

type What = "archive" | "recover" | "duplicate";
type Act = (what: What, character: LibraryCharacter) => void;

function CharacterRow({
  character,
  waits,
  onAct,
}: {
  character: LibraryCharacter;
  waits: boolean;
  onAct: Act;
}) {
  const { characterId, name, systemName, campaign, portraitFileId, lifecycle, playable, rights } = character;
  const src = useThumbnail(characterId, { fileId: portraitFileId ?? undefined });
  const item = (what: What, icon: MenuItem["icon"]): MenuItem => ({
    label: t(what),
    ...(icon && { icon }),
    onSelect: () => onAct(what, character),
  });
  const items = [
    ...(rights.own && lifecycle === "active" ? [item("duplicate", Copy)] : []),
    ...(rights.manage
      ? [lifecycle === "active" ? item("archive", Archive) : item("recover", ArchiveRestore)]
      : []),
  ];
  return (
    <Row
      title={name}
      detail={
        <>
          {campaign?.title ?? systemName} · <Ago at={character.updatedAt} />
        </>
      }
      before={<Portrait name={name} src={src} />}
      mark={
        waits ? (
          <Badge tone="warn">{t("waiting")}</Badge>
        ) : (
          lifecycle === "active" && !playable && <Badge>{t("campaignArchived")}</Badge>
        )
      }
      open={linkTo(`/characters/${characterId}`)}
      after={items.length > 0 && <Menu label={t("more", { name })} icon={EllipsisVertical} items={items} />}
    />
  );
}

/** What can be done to a character without opening it. The last thing can be taken back. */
function useActions() {
  const [last, setLast] = useState<{ what: What; character: LibraryCharacter; answer: CharacterMutation }>();
  const manage = useChange("PATCH /characters/{characterId}", { touches: [LIBRARY] });
  const copy = useChange("POST /characters/{characterId}/duplicate", { touches: [LIBRARY] });

  const act: Act = (what, character) => {
    const { characterId, revision: expectedRevision } = character;
    const params = { characterId };
    setLast(undefined);
    const onSuccess = (answer: CharacterMutation) => setLast({ what, character, answer });
    if (what === "duplicate") copy.mutate({ params }, { onSuccess });
    else manage.mutate({ params, body: { command: what, expectedRevision } }, { onSuccess });
  };
  const back = last && { ...last.character, revision: last.answer.revision };
  const said = { archive: "archived", recover: "recovered", duplicate: "duplicated" } as const;
  return {
    act,
    failed: manage.error ?? copy.error,
    done: last && back && (
      <Notice
        tone="ok"
        title={t(said[last.what], { name: last.character.name })}
        action={
          last.what === "duplicate" ? (
            <LinkButton to={`/characters/${last.answer.characterId}`}>{t("openCopy")}</LinkButton>
          ) : (
            <Button icon={Undo2} onClick={() => act(last.what === "archive" ? "recover" : "archive", back)}>
              {t("undo")}
            </Button>
          )
        }
      />
    ),
  };
}

import type { System } from "@sweetroll/contracts";
import { Archive, ArrowLeft, EllipsisVertical, Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "wouter";
import { Ago } from "../design/Ago.tsx";
import { TextField } from "../design/Field.tsx";
import { List, Row } from "../design/List.tsx";
import { Menu } from "../design/Overlay.tsx";
import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton, linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { useSystemActions } from "./actions.tsx";
import { useSystems } from "./data.ts";
import { accessName } from "./Sharing.tsx";

const t = texts("systems", {
  title: "Systems",
  archivedTitle: "Archived systems",
  yours: "Your systems",
  new: "New",
  find: "Find a system",
  none: "You have no systems yet",
  noneText:
    "A system is the rules of a game: attributes, dice, items and a sheet. Start with an empty one or with a starter system.",
  noneArchived: "Nothing is archived",
  notFound: "No system has this name",
  more: "More for {name}",
  showArchived: "Show archived systems",
  showActive: "Back to your systems",
});

/** The systems that someone made. */
export default function Library() {
  const [search] = useSearchParams();
  const archived = search.get("show") === "archived";
  // The two lists have their own search and their own last change.
  return <Shelf key={String(archived)} archived={archived} />;
}

function Shelf({ archived }: { archived: boolean }) {
  const { data, error, refetch } = useSystems();
  const [text, setText] = useState("");
  const { itemsFor, around } = useSystemActions();
  const systems = data?.filter(({ lifecycle }) => (lifecycle === "archived") === archived);
  const wanted = text.trim().toLocaleLowerCase();
  const found = (systems ?? []).filter(({ name }) => name.toLocaleLowerCase().includes(wanted));
  const title = t(archived ? "archivedTitle" : "yours");
  return (
    <Screen
      title={t(archived ? "archivedTitle" : "title")}
      actions={
        !archived && (
          <LinkButton to="/systems/new" look="primary" icon={Plus}>
            {t("new")}
          </LinkButton>
        )
      }
    >
      {around}
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {systems === undefined && !error && <Loading />}
      {systems?.length === 0 &&
        (archived ? <Empty title={t("noneArchived")} /> : <Empty title={t("none")}>{t("noneText")}</Empty>)}
      {systems !== undefined && systems.length > 0 && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {wanted !== "" && found.length === 0 && <Empty title={t("notFound")} />}
      {found.length > 0 && (
        <Section title={title}>
          <List label={title}>
            {found.map((system) => (
              <SystemRow key={system.systemId} system={system} items={itemsFor(system)} />
            ))}
          </List>
        </Section>
      )}
      <LinkButton
        to={archived ? "/systems" : "/systems?show=archived"}
        look="quiet"
        icon={archived ? ArrowLeft : Archive}
      >
        {t(archived ? "showActive" : "showArchived")}
      </LinkButton>
    </Screen>
  );
}

function SystemRow({
  system: { systemId, name, access, updatedAt },
  items,
}: {
  system: System;
  items: Parameters<typeof Menu>[0]["items"];
}) {
  return (
    <Row
      title={name}
      detail={
        <>
          {accessName(access)} · <Ago at={updatedAt} />
        </>
      }
      open={linkTo(`/systems/${systemId}`)}
      after={<Menu label={t("more", { name })} icon={EllipsisVertical} items={items} />}
    />
  );
}

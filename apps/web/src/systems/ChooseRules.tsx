import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useDeferredValue, useState } from "react";
import { useCall } from "../api/client.ts";
import { Ago } from "../design/Ago.tsx";
import { TextField } from "../design/Field.tsx";
import { List, Row } from "../design/List.tsx";
import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading } from "../shell/Screen.tsx";

const t = texts("chooseRules", {
  systems: "Your systems and public ones",
  starters: "Starter systems",
  startersText: "Small sets of rules that are ready to play.",
  find: "Find a system",
  notFound: "No system has this name",
  published: "Version {version} · ",
});

/** The rules that someone can play with. Each leads on to `pathOf` its version. */
export function ChooseRules({ pathOf }: { pathOf: (versionId: string) => string }) {
  const call = useCall();
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim());
  const systems = useQuery({
    queryKey: ["creation-versions", q],
    queryFn: ({ signal }) =>
      call(
        "GET /characters/creation-versions",
        { query: { latest: true, limit: 50, ...(q !== "" && { q }) } },
        { signal },
      ),
    placeholderData: (before) => before,
  });
  const starters = useQuery({
    queryKey: ["starters"],
    queryFn: ({ signal }) => call("GET /templates", {}, { signal }),
  });
  const versions = systems.data?.versions ?? [];
  const templates = (starters.data?.templates ?? []).filter(({ name }) =>
    name.toLocaleLowerCase().includes(q.toLocaleLowerCase()),
  );
  const problem = systems.error ?? starters.error;
  return (
    <>
      {problem && (
        <Problem error={problem} onRetry={() => void Promise.all([systems.refetch(), starters.refetch()])} />
      )}
      {!problem && (systems.data === undefined || starters.data === undefined) && <Loading />}
      {systems.data && starters.data && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {q !== "" && systems.data && versions.length + templates.length === 0 && (
        <Empty title={t("notFound")} />
      )}
      {versions.length > 0 && (
        <Rules title={t("systems")}>
          {versions.map(({ versionId, systemName, semanticVersion, createdAt }) => (
            <Row
              key={versionId}
              title={systemName}
              detail={
                <>
                  {t("published", { version: semanticVersion })}
                  <Ago at={createdAt} />
                </>
              }
              open={linkTo(pathOf(versionId))}
            />
          ))}
        </Rules>
      )}
      {templates.length > 0 && (
        <Rules title={t("starters")} text={t("startersText")}>
          {templates.map(({ versionId, name }) => (
            <Row key={versionId} title={name} open={linkTo(pathOf(versionId))} />
          ))}
        </Rules>
      )}
    </>
  );
}

const Rules = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <Section title={title}>
    {text && <p>{text}</p>}
    <List label={title}>{children}</List>
  </Section>
);

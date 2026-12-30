import type { CreationOptions } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useDeferredValue, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { useChange } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { Ago } from "../design/Ago.tsx";
import { Button } from "../design/Button.tsx";
import { CheckField, Choices, SelectField, TextField } from "../design/Field.tsx";
import { List, Row } from "../design/List.tsx";
import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton, linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { LIBRARY } from "./library.ts";

const t = texts("create", {
  title: "New character",
  choose: "Which rules does it use?",
  systems: "Your systems and public ones",
  starters: "Starter systems",
  startersText: "Small sets of rules that are ready to play.",
  find: "Find a system",
  notFound: "No system has this name",
  version: "Version {version}",
  published: "Version {version} · ",
  versionLabel: "Version",
  name: "Name",
  needsName: "Give it a name.",
  kind: "What it is",
  preset: "Start with",
  empty: "An empty sheet",
  extensions: "Extensions",
  create: "Create",
  other: "Choose other rules",
});

const pathOf = (versionId: string) => `/characters/new?version=${encodeURIComponent(versionId)}`;

/** Makes a character in two steps: the rules, then what it is called. */
export default function Create() {
  const [search] = useSearchParams();
  const versionId = search.get("version");
  return versionId === null ? <ChooseRules /> : <Describe versionId={versionId} />;
}

function ChooseRules() {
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
    <Screen title={t("title")} detail={t("choose")}>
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
    </Screen>
  );
}

const Rules = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <Section title={title}>
    {text && <p>{text}</p>}
    <List label={title}>{children}</List>
  </Section>
);

function Describe({ versionId }: { versionId: string }) {
  const call = useCall();
  const { data, error, refetch } = useQuery({
    queryKey: ["creation-options", versionId],
    queryFn: ({ signal }) =>
      call("GET /characters/creation-options", { query: { systemVersionId: versionId } }, { signal }),
  });
  return (
    <Screen
      title={t("title")}
      detail={data && `${data.systemName} · ${t("version", { version: data.semanticVersion })}`}
    >
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {!data && !error && <Loading />}
      {data && <Form key={versionId} options={data} />}
      {error && <LinkButton to="/characters/new">{t("other")}</LinkButton>}
    </Screen>
  );
}

/** What a character starts with: its name, and what the rules offer besides. */
export function Form({ options }: { options: CreationOptions }) {
  const { versionId } = options;
  const [, navigate] = useLocation();
  const entities = options.entities.filter(({ kind }) => kind === "playable");
  const extensions = options.extensions ?? [];
  const [name, setName] = useState("");
  const [entityId, setEntityId] = useState(entities[0]?.id ?? "");
  const [presetId, setPresetId] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [unnamed, setUnnamed] = useState(false);
  const presets = entities.find(({ id }) => id === entityId)?.presets ?? [];
  const create = useChange("POST /characters", {
    touches: [LIBRARY],
    onDone: ({ characterId }) => navigate(`/characters/${characterId}`, { replace: true }),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim() === "") {
      event.currentTarget.querySelector("input")?.focus();
      return setUnnamed(true);
    }
    create.mutate({
      body: {
        systemVersionId: versionId,
        entityDefinitionId: entityId,
        name: name.trim(),
        ...(presetId !== "" && { presetId }),
        ...(chosen.length > 0 && {
          extensions: extensions
            .filter(({ extensionId }) => chosen.includes(extensionId))
            .map(({ extensionId, versionId }) => ({ extensionId, versionId })),
        }),
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <Section title={options.systemName}>
        <TextField
          label={t("name")}
          value={name}
          maxLength={120}
          autoComplete="off"
          error={unnamed ? t("needsName") : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setUnnamed(false);
          }}
        />
        {entities.length > 1 && (
          <SelectField
            label={t("kind")}
            value={entityId}
            onChange={(event) => {
              setEntityId(event.target.value);
              setPresetId("");
            }}
          >
            {entities.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        {presets.length > 0 && (
          <SelectField
            label={t("preset")}
            value={presetId}
            onChange={(event) => setPresetId(event.target.value)}
          >
            <option value="">{t("empty")}</option>
            {presets.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        <OtherVersion options={options} />
        {extensions.length > 0 && (
          <Choices label={t("extensions")}>
            {extensions.map(({ extensionId, name, semanticVersion }) => (
              <CheckField
                key={extensionId}
                label={name}
                hint={t("version", { version: semanticVersion })}
                checked={chosen.includes(extensionId)}
                onChange={(event) =>
                  setChosen(
                    event.target.checked
                      ? [...chosen, extensionId]
                      : chosen.filter((other) => other !== extensionId),
                  )
                }
              />
            ))}
          </Choices>
        )}
        {create.error && <Problem error={create.error} />}
        <Button look="primary" wide submit busy={create.isPending}>
          {t("create")}
        </Button>
        <p>{linkTo("/characters/new")(t("other"))}</p>
      </Section>
    </form>
  );
}

/** Newer rules are not always what a table plays with. */
function OtherVersion({ options: { systemId, versionId } }: { options: CreationOptions }) {
  const call = useCall();
  const [, navigate] = useLocation();
  const { data } = useQuery({
    queryKey: ["creation-versions-of", systemId],
    queryFn: ({ signal }) =>
      call("GET /characters/creation-versions", { query: { systemId, limit: 100 } }, { signal }),
  });
  const versions = data?.versions ?? [];
  if (versions.length < 2 || !versions.some((version) => version.versionId === versionId)) return null;
  return (
    <SelectField
      label={t("versionLabel")}
      value={versionId}
      onChange={(event) => navigate(pathOf(event.target.value), { replace: true })}
    >
      {versions.map(({ versionId, semanticVersion }) => (
        <option key={versionId} value={versionId}>
          {semanticVersion}
        </option>
      ))}
    </SelectField>
  );
}

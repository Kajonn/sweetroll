import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { useChange } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { LongTextField, TextField } from "../design/Field.tsx";
import { Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { LinkButton, linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { ChooseRules } from "../systems/ChooseRules.tsx";
import { CAMPAIGNS } from "./data.ts";

const t = texts("newCampaign", {
  title: "New campaign",
  choose: "Which rules do you play with?",
  version: "Version {version}",
  name: "Name",
  needsName: "Give it a name.",
  description: "Description",
  descriptionHint: "Everyone in the campaign can read it.",
  create: "Start the campaign",
  other: "Choose other rules",
});

const pathOf = (versionId: string) => `/campaigns/new?version=${encodeURIComponent(versionId)}`;

/** Starts a campaign in two steps: the rules, then what it is called. */
export default function New() {
  const [search] = useSearchParams();
  const versionId = search.get("version");
  if (versionId !== null) return <Describe versionId={versionId} />;
  return (
    <Screen title={t("title")} detail={t("choose")}>
      <ChooseRules pathOf={pathOf} />
    </Screen>
  );
}

function Describe({ versionId }: { versionId: string }) {
  const call = useCall();
  const { data, error, refetch } = useQuery({
    queryKey: ["creation-options", versionId],
    queryFn: ({ signal }) =>
      call("GET /characters/creation-options", { query: { systemVersionId: versionId } }, { signal }),
  });
  return (
    <Screen title={t("title")} detail={data && t("version", { version: data.semanticVersion })}>
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {!data && !error && <Loading />}
      {data && <Form versionId={versionId} systemName={data.systemName} />}
      {error && <LinkButton to="/campaigns/new">{t("other")}</LinkButton>}
    </Screen>
  );
}

function Form({ versionId, systemName }: { versionId: string; systemName: string }) {
  const [, navigate] = useLocation();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [unnamed, setUnnamed] = useState(false);
  const create = useChange("POST /campaigns", {
    touches: [CAMPAIGNS],
    onDone: ({ campaignId }) => navigate(`/campaigns/${campaignId}`, { replace: true }),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (title.trim() === "") {
      event.currentTarget.querySelector("input")?.focus();
      return setUnnamed(true);
    }
    create.mutate({
      body: { systemVersionId: versionId, title: title.trim(), description: description.trim() },
    });
  };
  return (
    <form onSubmit={submit}>
      <Section title={systemName}>
        <TextField
          label={t("name")}
          value={title}
          maxLength={200}
          autoComplete="off"
          error={unnamed ? t("needsName") : undefined}
          onChange={(event) => {
            setTitle(event.target.value);
            setUnnamed(false);
          }}
        />
        <LongTextField
          label={t("description")}
          hint={t("descriptionHint")}
          value={description}
          maxLength={10_000}
          onChange={(event) => setDescription(event.target.value)}
        />
        {create.error && <Problem error={create.error} />}
        <Button look="primary" wide submit busy={create.isPending}>
          {t("create")}
        </Button>
        <p>{linkTo("/campaigns/new")(t("other"))}</p>
      </Section>
    </form>
  );
}

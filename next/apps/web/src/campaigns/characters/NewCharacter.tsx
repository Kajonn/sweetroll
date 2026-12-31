import { type FormEvent, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { Button } from "../../design/Button.tsx";
import { SelectField, TextField } from "../../design/Field.tsx";
import { Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";
import { nameIn } from "../people.ts";
import { type Kind, useKinds } from "./characters.ts";

const t = texts("newCampaignCharacter", {
  title: "New character",
  name: "Name",
  needsName: "Give it a name.",
  kind: "What it is",
  preset: "Start with",
  empty: "An empty sheet",
  plays: "Who plays it",
  playsHint: "You can change this later, also for several people.",
  nobody: "Nobody yet",
  create: "Create",
  bringIn: "Bring in a character that you have instead",
});

/** Makes a character that belongs to the campaign. */
export function NewCharacter() {
  const { gm, home, overview } = useCampaign();
  const { data: kinds, error, refetch } = useKinds();
  // What is not for players is the GM's to make.
  const own = kinds?.filter(({ kind }) => gm || kind === "playable");
  return (
    <Below title={t("title")} {...(gm && { to: { name: overview.campaign.title, path: home } })}>
      {error && !kinds && <Problem error={error} onRetry={() => void refetch()} />}
      {!kinds && !error && <Loading />}
      {own && <Form kinds={own} />}
    </Below>
  );
}

function Form({ kinds }: { kinds: readonly Kind[] }) {
  const { gm, home, overview, open, connected } = useCampaign();
  const [, navigate] = useLocation();
  const [search] = useSearchParams();
  const wanted = kinds.find(({ label }) => label === search.get("kind")) ?? kinds[0];
  const [name, setName] = useState("");
  const [unnamed, setUnnamed] = useState(false);
  const [kindId, setKindId] = useState(wanted?.id ?? "");
  const [presetId, setPresetId] = useState("");
  const [player, setPlayer] = useState("");
  const presets = kinds.find(({ id }) => id === kindId)?.presets ?? [];
  const create = useCampaignChange("POST /campaigns/{campaignId}/characters", {
    touches: ["characters"],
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
        name: name.trim(),
        entityDefinitionId: kindId,
        ...(presetId !== "" && { presetId }),
        ...(player !== "" && { controllerUserIds: [player] }),
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <Section title={overview.rules.systemName}>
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
        {kinds.length > 1 && (
          <SelectField
            label={t("kind")}
            value={kindId}
            onChange={(event) => {
              setKindId(event.target.value);
              setPresetId("");
            }}
          >
            {kinds.map(({ id, label }) => (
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
        {gm && (
          <SelectField
            label={t("plays")}
            hint={t("playsHint")}
            value={player}
            onChange={(event) => setPlayer(event.target.value)}
          >
            <option value="">{t("nobody")}</option>
            {overview.people.map(({ userId }) => (
              <option key={userId} value={userId}>
                {nameIn(overview, userId)}
              </option>
            ))}
          </SelectField>
        )}
        {create.error && <Problem error={create.error} />}
        <Button look="primary" wide submit disabled={!open || !connected} busy={create.isPending}>
          {t("create")}
        </Button>
        <p>{linkTo(`${home}/characters/bring-in`)(t("bringIn"))}</p>
      </Section>
    </form>
  );
}

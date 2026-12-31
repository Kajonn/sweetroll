import type { CampaignCompositionCheck } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useCall } from "../../api/client.ts";
import { ChoiceList, confirmOf, titleOf } from "../../composition/ChoiceList.tsx";
import type { Choice } from "../../composition/choices.ts";
import { ReleaseNotes } from "../../composition/ReleaseNotes.tsx";
import { type ChangeReport, Lines, linesOf } from "../../composition/Report.tsx";
import { Button } from "../../design/Button.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Notice, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";
import { campaignKey } from "../data.ts";

const t = texts("campaignRules", {
  title: "Rules and extensions",
  together:
    "All characters and campaign items move together. If one of them does not fit, nothing is changed.",
  moved: "The campaign has new rules",
  cancel: "Keep the rules as they are",
  ok: "Everyone fits these rules",
  okText: {
    one: "{count} character moves with the campaign.",
    other: "{count} characters move with the campaign.",
  },
  same: "All values stay as they are.",
  blocked: "Not everyone fits these rules",
  blockedText: "Change what is in the way, then try it again. Nothing was changed.",
  item: "Campaign item",
});

/** Other versions and extensions for a whole campaign, tried before they are taken. */
export default function Rules() {
  const call = useCall();
  const { campaignId, overview, open, connected } = useCampaign();
  const { data, error, refetch } = useCampaignRead(["rules"], (signal) =>
    call("GET /campaigns/{campaignId}/composition-options", { params: { campaignId } }, { signal }),
  );
  const [chosen, setChosen] = useState<Choice>();
  const [moved, setMoved] = useState(false);
  return (
    <Below title={t("title")}>
      {moved && <Notice tone="ok" title={t("moved")} />}
      <Section title={overview.rules.systemName}>
        <p>{t("together")}</p>
        {!data && (error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />)}
        {data && (
          <ChoiceList
            options={data}
            systemName={overview.rules.systemName}
            onChoose={open && connected ? setChosen : undefined}
          />
        )}
      </Section>
      <Try
        choice={chosen}
        onClose={() => setChosen(undefined)}
        onMoved={() => {
          setChosen(undefined);
          setMoved(true);
        }}
      />
    </Below>
  );
}

function Try({
  choice,
  onClose,
  onMoved,
}: {
  choice: Choice | undefined;
  onClose: () => void;
  onMoved: () => void;
}) {
  const call = useCall();
  const { campaignId, overview, connected } = useCampaign();
  const change = useCampaignChange("POST /campaigns/{campaignId}/composition", {
    touches: ["rules", "characters", "items", "decks"],
    onDone: onMoved,
    // What someone read about the change held for the campaign as it was.
    overwrites: true,
  });
  const { revision } = overview.campaign;
  const { data, error, refetch } = useQuery({
    queryKey: campaignKey(campaignId, "rules", "check", String(revision), JSON.stringify(choice?.target)),
    queryFn: ({ signal }) => {
      const target = choice?.target ?? { systemVersionId: "", extensions: [] };
      const input = { params: { campaignId }, body: { target } };
      return call("POST /campaigns/{campaignId}/composition-check", input, { signal });
    },
    enabled: choice !== undefined && !change.isPending,
    staleTime: 0,
  });
  const close = () => {
    change.reset();
    onClose();
  };
  return (
    <Dialog
      title={choice ? titleOf(choice) : ""}
      open={choice !== undefined}
      onClose={close}
      actions={
        <>
          <Button onClick={close}>{t("cancel")}</Button>
          {choice && data?.ok && (
            <Button
              look="primary"
              busy={change.isPending}
              disabled={!connected && !change.isPending}
              onClick={() => change.mutate({ body: { target: choice.target } })}
            >
              {confirmOf(choice)}
            </Button>
          )}
        </>
      }
    >
      <ReleaseNotes of={choice} />
      {change.error && <Problem error={change.error} />}
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {data ? <Everyone of={data} /> : !error && <Loading />}
    </Dialog>
  );
}

const linesOfOne = (report: ChangeReport): string[] =>
  report.ok ? linesOf(report) : report.blockers.map(({ message }) => message);

/** What the change does to each character and item: only what is in the way, if something is. */
export function Everyone({ of: { ok, characters, templates } }: { of: CampaignCompositionCheck }) {
  const told = [
    ...characters.map(({ characterId, name, report, ok }) => ({
      key: characterId,
      name,
      detail: undefined,
      ok,
      lines: linesOfOne(report),
    })),
    ...templates.map(({ templateId, name, ok, blockers }) => ({
      key: templateId,
      name,
      detail: t("item"),
      ok,
      lines: blockers.map(({ message }) => message),
    })),
  ].filter((one) => one.lines.length > 0 && (ok || !one.ok));
  return (
    <>
      <Notice
        tone={ok ? "ok" : "warn"}
        icon={ok ? CircleCheck : TriangleAlert}
        title={t(ok ? "ok" : "blocked")}
      >
        {!ok && t("blockedText")}
        {ok && t("okText", { count: characters.length })}
        {ok && told.length === 0 && ` ${t("same")}`}
      </Notice>
      {told.length > 0 && (
        <List label={t(ok ? "ok" : "blocked")}>
          {told.map(({ key, name, detail, lines }) => (
            <Row key={key} title={name} detail={detail}>
              <Lines of={lines} />
            </Row>
          ))}
        </List>
      )}
    </>
  );
}

import type { Proposal } from "@sweetroll/contracts";
import { Lightbulb } from "lucide-react";
import { Redirect, useParams } from "wouter";
import { Ago } from "../../design/Ago.tsx";
import { List, Row } from "../../design/List.tsx";
import { More } from "../../design/More.tsx";
import { Badge, Empty, Portrait } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { nameIn } from "../people.ts";
import { kindName, pictureOf, useProposals } from "./items.ts";
import { NewProposal, ProposalScreen } from "./ProposalScreen.tsx";

const t = texts("proposals", {
  title: "Proposals",
  yours: "Your proposals",
  propose: "Propose an item",
  waiting: "Waiting for you",
  noneWaiting: "Nothing waits for you",
  noneWaitingText: "Players can propose items for this campaign. You decide here.",
  decided: "Decided",
  none: "No proposals yet",
  noneText: "Is something missing in the campaign? Your GM gets what you propose, and decides.",
  from: "from {name}",
  pending: "Waiting",
  approved: "Approved",
  rejected: "Rejected",
});

/** What players want in the campaign: all of it for GMs, their own for a player. */
export default function Proposals() {
  const { item } = useParams<{ item?: string }>();
  const { gm, open, home } = useCampaign();
  if (item === undefined) return gm ? <ForGm /> : <Own />;
  if (item === "new") return gm || !open ? <Redirect to={`${home}/items`} replace /> : <NewProposal />;
  return <ProposalScreen key={item} proposalId={item} />;
}

function ForGm() {
  const { data: proposals, error, refetch } = useProposals();
  const waiting = proposals?.filter(({ status }) => status === "pending") ?? [];
  const decided = proposals?.filter(({ status }) => status !== "pending") ?? [];
  return (
    <Below title={t("title")}>
      {!proposals && (error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />)}
      {proposals && waiting.length === 0 && <Empty title={t("noneWaiting")}>{t("noneWaitingText")}</Empty>}
      {waiting.length > 0 && <Rows label={t("waiting")} proposals={waiting} />}
      {decided.length > 0 && (
        <More label={t("decided")}>
          <Rows label={t("decided")} proposals={decided} />
        </More>
      )}
    </Below>
  );
}

function Own() {
  const { home, open } = useCampaign();
  const { data: proposals, error, refetch } = useProposals();
  return (
    <Below
      title={t("yours")}
      actions={
        open && (
          <LinkButton to={`${home}/proposals/new`} look="primary" icon={Lightbulb}>
            {t("propose")}
          </LinkButton>
        )
      }
    >
      {!proposals && (error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />)}
      {proposals?.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {proposals && proposals.length > 0 && <Rows label={t("yours")} proposals={proposals} />}
    </Below>
  );
}

const TONES = { pending: "info", approved: "ok", rejected: "warn" } as const;

function Rows({ label, proposals }: { label: string; proposals: readonly Proposal[] }) {
  const { gm, home, overview } = useCampaign();
  return (
    <List label={label}>
      {proposals.map((proposal) => {
        const { content, createdAt, kind, proposalId, status, submitterId } = proposal;
        const from = gm ? `${t("from", { name: nameIn(overview, submitterId) })} · ` : "";
        return (
          <Row
            key={proposalId}
            before={<Portrait name={content.name} src={pictureOf(proposal, "small")} size="s" />}
            title={content.name}
            detail={
              <>
                {`${kindName(kind)} · ${from}`}
                <Ago at={createdAt} />
              </>
            }
            mark={(!gm || status !== "pending") && <Badge tone={TONES[status]}>{t(status)}</Badge>}
            open={linkTo(`${home}/proposals/${proposalId}`)}
          />
        );
      })}
    </List>
  );
}

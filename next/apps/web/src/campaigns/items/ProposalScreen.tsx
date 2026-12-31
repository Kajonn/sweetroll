import type { Proposal } from "@sweetroll/contracts";
import { Check, X } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useLocation } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import { ApiError } from "../../api/call.ts";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Ago } from "../../design/Ago.tsx";
import { Button } from "../../design/Button.tsx";
import { LongTextField } from "../../design/Field.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { Below } from "../Below.tsx";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import styles from "../notes/note.module.css";
import { nameIn } from "../people.ts";
import { AboutItem } from "./AboutItem.tsx";
import { ProposalPicture } from "./ItemPicture.tsx";
import { kindName, useTouched } from "./items.ts";
import { ProposalForm } from "./ProposalForm.tsx";

const t = texts("proposal", {
  proposals: "Proposals",
  yours: "Your proposals",
  proposal: "Proposal",
  new: "Propose an item",
  gone: "This proposal is not here",
  goneText: "It does not exist, or it is not yours.",
  all: "Go to the proposals",
  from: "from {name}",
  times: "{count} at once",
  sent: "Sent to your GM",
  waiting: "Waiting for a GM",
  approve: "Approve",
  approveNote: "Once you approve it, it is a campaign item that all players see.",
  reject: "Reject",
  rejectTitle: "Reject “{name}”",
  reason: "Reason",
  reasonHint: "You can leave it empty. The player reads it.",
  cancel: "Cancel",
  approved: "Approved",
  approvedBy: "It is a campaign item now.",
  open: "Open the item",
  rejected: "Rejected",
  noReason: "No reason was given.",
  left: "The player who sent it has left the campaign, so it can only be rejected.",
  full: "The campaign has no room for more items, so it can only be rejected.",
});

const useBack = () => {
  const { gm, home } = useCampaign();
  return { name: t(gm ? "proposals" : "yours"), path: `${home}/proposals` };
};

export function NewProposal() {
  const [, navigate] = useLocation();
  const { home } = useCampaign();
  const back = useBack();
  return (
    <Below title={t("new")} to={back}>
      <ProposalForm
        onSent={({ proposalId }) =>
          navigate(`${back.path}/${proposalId}`, { replace: true, state: { sent: true } })
        }
        onCancel={() => navigate(`${home}/items`, { replace: true })}
      />
    </Below>
  );
}

/** One proposal: for its player to follow, and for a GM to decide about. */
export function ProposalScreen({ proposalId }: { proposalId: string }) {
  const call = useCall();
  const back = useBack();
  const { campaignId } = useCampaign();
  const {
    data: proposal,
    error,
    refetch,
  } = useCampaignRead(["proposals", proposalId], (signal) =>
    call(
      "GET /campaigns/{campaignId}/item-proposals/{proposalId}",
      { params: { campaignId, proposalId } },
      { signal },
    ),
  );
  if (error instanceof ApiError && [400, 403, 404].includes(error.status))
    return (
      <Below title={t("proposal")} to={back}>
        <Empty title={t("gone")} action={linkTo(back.path)(t("all"))}>
          {t("goneText")}
        </Empty>
      </Below>
    );
  if (proposal === undefined)
    return (
      <Below title={t("proposal")} to={back}>
        {error ? <Problem error={error} onRetry={() => void refetch()} /> : <Loading />}
      </Below>
    );
  return <OneProposal proposal={proposal} />;
}

function OneProposal({ proposal }: { proposal: Proposal }) {
  const { gm, open, overview } = useCampaign();
  const back = useBack();
  const { content, createdAt, kind, status, submitterId } = proposal;
  const { defaultQuantity = 1 } = content;
  const isPending = status === "pending";
  const detail = [
    kindName(kind),
    ...(defaultQuantity > 1 ? [t("times", { count: defaultQuantity })] : []),
    ...(gm ? [t("from", { name: nameIn(overview, submitterId) })] : []),
  ];
  return (
    <Below
      title={content.name}
      detail={
        <>
          {detail.map((text) => `${text} · `).join("")}
          <Ago at={createdAt} />
        </>
      }
      to={back}
      actions={
        isPending && open && (gm ? <Decide proposal={proposal} /> : <ProposalPicture proposal={proposal} />)
      }
    >
      <Standing proposal={proposal} />
      <AboutItem of={proposal} />
    </Below>
  );
}

/** How far it is, and what a GM said about it. */
function Standing({
  proposal: { approvedTemplateId, decision, eligibility, status },
}: {
  proposal: Proposal;
}) {
  const { gm, home } = useCampaign();
  const { sent = false } = useHistoryState<{ sent?: boolean } | null>() ?? {};
  if (status === "approved")
    return (
      <Notice
        tone="ok"
        title={t("approved")}
        action={
          approvedTemplateId && (
            <LinkButton to={`${home}/items/${approvedTemplateId}`}>{t("open")}</LinkButton>
          )
        }
      >
        {t("approvedBy")}
      </Notice>
    );
  if (status === "rejected")
    return (
      <Notice tone="warn" title={t("rejected")}>
        <p className={styles.text}>{decision?.reason?.trim() || t("noReason")}</p>
      </Notice>
    );
  if (!gm) return <Notice tone={sent ? "ok" : "info"} title={t(sent ? "sent" : "waiting")} />;
  const { reason } = eligibility ?? {};
  if (reason === "submitter_inactive") return <Notice tone="warn" title={t("left")} />;
  if (reason === "catalog_full") return <Notice tone="warn" title={t("full")} />;
  return <p>{t("approveNote")}</p>;
}

function Decide({ proposal }: { proposal: Proposal }) {
  const { campaignId, connected } = useCampaign();
  const [asks, setAsks] = useState(false);
  const [reason, setReason] = useState("");
  const form = useId();
  const touches = useTouched("proposals", "items", "overview");
  const approve = useChange("POST /campaigns/{campaignId}/item-proposals/{proposalId}/approve", { touches });
  const reject = useChange("POST /campaigns/{campaignId}/item-proposals/{proposalId}/reject", { touches });
  const { content, eligibility, imageRevision, proposalId, revision } = proposal;
  const params = { campaignId, proposalId };
  const seen = {
    expectedProposalRevision: revision,
    // What is decided about is also the picture that is shown here.
    ...(imageRevision !== undefined && { expectedImageRevision: imageRevision }),
  };
  const close = () => {
    setAsks(false);
    reject.reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reject.isPending) return;
    const said = reason.trim();
    reject.mutate(
      { params, body: { ...seen, ...(said !== "" && { reason: said }) } },
      { onSuccess: () => setAsks(false) },
    );
  };
  return (
    <>
      <Button
        look="primary"
        icon={Check}
        disabled={!connected || eligibility?.canApprove === false}
        busy={approve.isPending}
        onClick={() => approve.mutate({ params, body: seen })}
      >
        {t("approve")}
      </Button>
      <Button icon={X} disabled={!connected || approve.isPending} onClick={() => setAsks(true)}>
        {t("reject")}
      </Button>
      {approve.error && <Problem error={approve.error} />}
      <Dialog
        title={t("rejectTitle", { name: content.name })}
        open={asks}
        onClose={close}
        actions={
          <>
            <Button onClick={close}>{t("cancel")}</Button>
            <Button look="primary" submit form={form} busy={reject.isPending}>
              {t("reject")}
            </Button>
          </>
        }
      >
        <form id={form} onSubmit={submit}>
          {reject.error && <Problem error={reject.error} />}
          <LongTextField
            label={t("reason")}
            hint={t("reasonHint")}
            value={reason}
            maxLength={2000}
            data-first
            onChange={(event) => setReason(event.target.value)}
          />
        </form>
      </Dialog>
    </>
  );
}

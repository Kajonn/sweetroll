import type { CampaignTemplate, Proposal } from "@sweetroll/contracts";
import { ImagePlus } from "lucide-react";
import { useState } from "react";
import { UPLOAD_MS, useChange } from "../../api/change.ts";
import { Button } from "../../design/Button.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { texts } from "../../i18n/texts.ts";
import type { NewPicture } from "../../pictures/PictureForm.tsx";
import { page, Part } from "../../shell/pages.ts";
import { useCampaign } from "../CampaignContext.ts";
import { useTouched } from "./items.ts";

const t = texts("campaignItemPicture", {
  add: "Add a picture",
  change: "Change picture",
  title: "Picture of {name}",
});

/** Reads and shrinks pictures, so it comes when someone has one to give. */
const FORM = page(() => import("../../pictures/PictureForm.tsx"));

/** Gives a campaign item its picture, or takes it away. */
export function ItemPicture({ item }: { item: CampaignTemplate }) {
  const { campaignId } = useCampaign();
  const touches = useTouched("items");
  const params = { campaignId, templateId: item.templateId };
  const seen = { expectedTemplateRevision: item.revision };
  const put = useChange("PUT /campaigns/{campaignId}/item-templates/{templateId}/image", {
    touches,
    timeoutMs: UPLOAD_MS,
  });
  const remove = useChange("DELETE /campaigns/{campaignId}/item-templates/{templateId}/image", { touches });
  return (
    <PictureButton
      of={item}
      busy={put.isPending || remove.isPending}
      error={put.error ?? remove.error}
      onSave={(picture, done) => put.mutate({ params, body: { ...picture, ...seen } }, { onSuccess: done })}
      onRemove={(done) => remove.mutate({ params, body: seen }, { onSuccess: done })}
    />
  );
}

/** The same for a proposal, as long as no GM decided about it. */
export function ProposalPicture({ proposal }: { proposal: Proposal }) {
  const { campaignId } = useCampaign();
  const touches = useTouched("proposals");
  const params = { campaignId, proposalId: proposal.proposalId };
  const seen = {
    expectedProposalRevision: proposal.revision,
    expectedImageRevision: proposal.imageRevision ?? 0,
  };
  const put = useChange("PUT /campaigns/{campaignId}/item-proposals/{proposalId}/image", {
    touches,
    timeoutMs: UPLOAD_MS,
  });
  const remove = useChange("DELETE /campaigns/{campaignId}/item-proposals/{proposalId}/image", { touches });
  return (
    <PictureButton
      of={proposal}
      busy={put.isPending || remove.isPending}
      error={put.error ?? remove.error}
      onSave={(picture, done) => put.mutate({ params, body: { ...picture, ...seen } }, { onSuccess: done })}
      onRemove={(done) => remove.mutate({ params, body: seen }, { onSuccess: done })}
    />
  );
}

function PictureButton({
  of: { content, image },
  busy,
  error,
  onSave,
  onRemove,
}: {
  of: CampaignTemplate | Proposal;
  busy: boolean;
  error: unknown;
  onSave: (picture: NewPicture, done: () => void) => void;
  onRemove: (done: () => void) => void;
}) {
  const { connected } = useCampaign();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button icon={ImagePlus} disabled={!connected} onClick={() => setOpen(true)}>
        {t(image ? "change" : "add")}
      </Button>
      <Dialog title={t("title", { name: content.name })} open={open} onClose={close}>
        {open && (
          <Part
            page={FORM}
            about={image?.description ?? content.name}
            busy={busy}
            error={error}
            onSave={(picture: NewPicture) => onSave(picture, close)}
            onRemove={image ? () => onRemove(close) : undefined}
            onCancel={close}
          />
        )}
      </Dialog>
    </>
  );
}

import type { CampaignImageState } from "@sweetroll/contracts";
import type { ImageDescriptor } from "@sweetroll/rules/schema";
import { findAsset } from "../../kernel/assets.ts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  type Rejection,
  reject,
  staleRevision,
} from "../../kernel/command.ts";
import { changeImage, type ImageChange, type ImageUpload } from "../../kernel/image-commands.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { AssetVariant } from "../../platform/asset-files.ts";
import { campaignRights } from "../../policy/campaigns.ts";
import type { CharacterServices } from "../characters/services.ts";
import { notFound } from "../systems/services.ts";
import { proposalChanged } from "./changes.ts";
import { campaignTrace, inCampaign, type OnCampaign, refuseClosed, refuseNotGm } from "./commands.ts";
import {
  type OnProposal,
  openProposal,
  type ProposalRecord,
  saveProposal,
  type WithProposal,
} from "./proposal-records.ts";
import { saveTemplate, type TemplateRecord } from "./template-records.ts";
import {
  changedTemplate,
  openTemplate,
  refuseShelved,
  templateTrace,
  type WithTemplate,
} from "./templates.ts";

// The art of a campaign's template and the picture of a suggestion. A
// template's art counts as its content; a suggestion's picture has a revision
// of its own.

export type PictureTarget =
  | (OnCampaign & { readonly templateId: string })
  | (OnProposal & { readonly templateId?: never });

const templateState = ({ revision, image }: TemplateRecord): CampaignImageState => ({ revision, image });
const proposalState = ({ revision, image, imageRevision }: ProposalRecord): CampaignImageState => ({
  revision: imageRevision,
  image,
  parentRevision: revision,
});

export async function readPicture(
  { pool }: CharacterServices,
  principal: Principal,
  target: PictureTarget,
): Promise<CampaignImageState | undefined> {
  if (target.templateId !== undefined) {
    const open = await openTemplate(pool, principal, target);
    return open && campaignRights(principal, open.seat.role).read ? templateState(open.template) : undefined;
  }
  const open = await openProposal(pool, principal, target);
  return open && campaignRights(principal, open.seat.role).read ? proposalState(open.proposal) : undefined;
}

type SetTemplateArt = OnCampaign & { readonly templateId: string } & ImageChange;

const refuseTemplateArt = (open: WithTemplate): Rejection | undefined =>
  refuseNotGm(open) ?? refuseClosed(open) ?? refuseShelved(open.template);

const templateArt = (
  dropped: string[],
): Feature<SetTemplateArt, WithTemplate, TemplateRecord, CampaignImageState> => ({
  ...inCampaign,
  kind: "template.picture",
  receiptInput: ({ image: _image, ...request }) => request,
  load: (tx, target, principal) => openTemplate(tx, principal, target, { lock: true }),
  revision: ({ template }) => template.revision,
  decide(open, { image }, { now }) {
    const refused = refuseTemplateArt(open);
    if (refused !== undefined) return refused;
    const { template } = open;
    const next = changedTemplate(template, now, { image, contentRevision: template.contentRevision + 1 });
    return { ok: true, change: next, result: templateState(next), ...templateTrace(next, "picture") };
  },
  async save(tx, _open, template) {
    dropped.push(...(await saveTemplate(tx, template)));
  },
});

type SetProposalPicture = OnProposal & { readonly expectedImageRevision: number } & ImageChange;

const refuseProposalPicture = (
  open: WithProposal,
  { userId }: Principal,
  expectedImageRevision: number,
): Rejection | undefined => {
  const { proposal } = open;
  if (proposal.submitterId !== userId) {
    return reject("forbidden", "Only who made the suggestion changes its picture.");
  }
  const refused = refuseClosed(open);
  if (refused !== undefined) return refused;
  if (proposal.status !== "pending")
    return reject("conflict", `The suggestion is ${proposal.status} already.`);
  return proposal.imageRevision === expectedImageRevision ? undefined : staleRevision(proposal.imageRevision);
};

const proposalPicture = (
  dropped: string[],
): Feature<SetProposalPicture, WithProposal, ProposalRecord, CampaignImageState> => ({
  ...inCampaign,
  kind: "proposal.picture",
  receiptInput: ({ image: _image, ...request }) => request,
  load: (tx, target, principal) => openProposal(tx, principal, target, "shared"),
  revision: ({ proposal }) => proposal.revision,
  decide(open, { image, expectedImageRevision }, { principal, now }) {
    const refused = refuseProposalPicture(open, principal, expectedImageRevision);
    if (refused !== undefined) return refused;
    const { proposal } = open;
    const next = {
      ...proposal,
      image,
      imageRevision: proposal.imageRevision + 1,
      updatedAt: now.toISOString(),
    };
    const { campaignId, proposalId } = proposal;
    const trace = campaignTrace(campaignId, "proposal_picture_changed", { proposalId });
    return {
      ok: true,
      change: next,
      result: proposalState(next),
      ...trace,
      announce: [proposalChanged(next)],
    };
  },
  async save(tx, _open, proposal) {
    dropped.push(...(await saveProposal(tx, proposal)));
  },
});

const refusalOf = (rejection: Rejection | undefined) =>
  rejection && failure(rejection.code, rejection.message, rejection.details);

/** Sets the art of a template, or removes it when `upload` is null. */
export async function changeTemplateArt(
  services: CharacterServices,
  principal: Principal,
  target: OnCampaign & { readonly templateId: string },
  upload: ImageUpload | null,
  meta: CommandMeta,
): Promise<CommandResult<CampaignImageState>> {
  const open = await openTemplate(services.pool, principal, target);
  if (open === undefined) return notFound;
  const { revision } = open.template;
  return changeImage(services, principal, target, upload, meta, {
    feature: templateArt,
    revision,
    refuse: () =>
      refusalOf(
        refuseTemplateArt(open) ?? (revision === meta.expectedRevision ? undefined : staleRevision(revision)),
      ),
  });
}

/** Sets the picture of a suggestion, or removes it when `upload` is null. */
export async function changeProposalPicture(
  services: CharacterServices,
  principal: Principal,
  target: OnProposal & { readonly expectedImageRevision: number },
  upload: ImageUpload | null,
  meta: CommandMeta,
): Promise<CommandResult<CampaignImageState>> {
  const open = await openProposal(services.pool, principal, target);
  if (open === undefined) return notFound;
  const { revision, imageRevision } = open.proposal;
  return changeImage(services, principal, target, upload, meta, {
    feature: proposalPicture,
    revision: imageRevision,
    refuse: () =>
      refusalOf(
        refuseProposalPicture(open, principal, target.expectedImageRevision) ??
          (revision === meta.expectedRevision ? undefined : staleRevision(revision)),
      ),
  });
}

/** The bytes of a picture while it is the one that shows. */
export async function downloadPicture(
  services: CharacterServices,
  principal: Principal,
  target: PictureTarget,
  fileId: string,
  variant: AssetVariant,
): Promise<{ contentType: string; bytes: Buffer } | undefined> {
  const image: ImageDescriptor | null | undefined = (await readPicture(services, principal, target))?.image;
  if (image == null || image.fileId !== fileId.toLowerCase()) return undefined;
  const asset = await findAsset(services.pool, image.fileId);
  const bytes = asset && (await services.assets.read(asset, variant));
  return asset && bytes && { contentType: variant === "thumbnail" ? "image/webp" : asset.mediaType, bytes };
}

import { randomUUID } from "node:crypto";
import type { Campaign, Composition } from "@sweetroll/contracts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  findReplay,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { CharacterServices } from "../characters/services.ts";
import { holdVersions, usableComposition } from "../systems/composition.ts";
import { campaignChanged } from "./changes.ts";
import {
  campaignTrace,
  changedCampaign,
  enterCampaign,
  type OnCampaign,
  onCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import {
  type CampaignRecord,
  campaignJson,
  insertCampaign,
  type OpenCampaign,
  saveCampaign,
  saveMember,
} from "./records.ts";

// A campaign as a whole: opening, reading, changing, closing.

export type CreateCampaign = {
  readonly systemVersionId: string;
  readonly title: string;
  readonly description?: string | undefined;
};
type NewCampaign = {
  readonly request: CreateCampaign;
  readonly campaignId: string;
  readonly composition: Composition;
};

const createFeature: Feature<NewCampaign, true, CampaignRecord, Campaign> = {
  kind: "campaign.create",
  scope: "campaigns:write",
  receiptInput: ({ request }) => request,
  async load(tx, { composition }, principal) {
    // Someone may have closed or deleted the rules since they were read.
    await holdVersions(tx, composition);
    return (await usableComposition(tx, principal, composition)).ok ? true : undefined;
  },
  canAccess: () => true,
  decide(_versions, { request, campaignId, composition }, { principal, now }) {
    const time = now.toISOString();
    const campaign: CampaignRecord = {
      campaignId,
      ownerId: principal.userId,
      title: request.title.trim(),
      description: request.description ?? "",
      composition,
      previousComposition: null,
      status: "active",
      revision: 1,
      accessRevision: 1,
      archivedAt: null,
      createdAt: time,
      updatedAt: time,
    };
    return {
      ok: true,
      change: campaign,
      result: campaignJson(campaign),
      ...campaignTrace(campaignId, "campaign_created"),
    };
  },
  async save(tx, _versions, campaign) {
    await insertCampaign(tx, campaign);
    const { campaignId, ownerId: userId, createdAt, updatedAt } = campaign;
    await saveMember(tx, {
      campaignId,
      userId,
      role: "owner",
      status: "active",
      generation: 1,
      createdAt,
      updatedAt,
    });
  },
};

export async function createCampaign(
  services: CharacterServices,
  principal: Principal,
  request: CreateCampaign,
  meta: CommandMeta,
): Promise<CommandResult<Campaign>> {
  const replayed = await findReplay<Campaign>(services, createFeature, principal, request, meta);
  if (replayed !== undefined) return replayed;
  const { systemVersionId } = request;
  const usable = await usableComposition(services.pool, principal, { systemVersionId, extensions: [] });
  if (!usable.ok) return usable;
  const command = { request, campaignId: randomUUID(), composition: usable.result };
  return runCommand(services.kernel, createFeature, principal, command, meta);
}

/** A campaign with the look that its rules give it. */
export async function readCampaign(
  services: CharacterServices,
  principal: Principal,
  campaignId: string,
): Promise<CommandResult<Campaign>> {
  const entered = await enterCampaign(services.pool, principal, campaignId);
  if (!entered.ok) return entered;
  const { campaign } = entered.result;
  const { systemVersionId, extensions } = campaign.composition;
  const rules = await services.packages.loadEffective(systemVersionId, extensions);
  const presentation = rules.ok ? rules.value.presentation : undefined;
  const result = { ...campaignJson(campaign), ...(presentation && { presentation }) };
  return { ok: true, replayed: false, result };
}

export type ChangeCampaign = OnCampaign &
  (
    | {
        readonly command: "update";
        readonly title?: string | undefined;
        readonly description?: string | undefined;
      }
    | { readonly command: "archive" }
    | { readonly command: "recover" }
  );

export const changeCampaign: Feature<ChangeCampaign, OpenCampaign, CampaignRecord, Campaign> = {
  ...onCampaign,
  kind: "campaign.change",
  decide(open, command, { now }) {
    const { campaign } = open;
    const refused = refuseNotGm(open) ?? (command.command === "recover" ? undefined : refuseClosed(open));
    if (refused !== undefined) return refused;
    const saved = (next: CampaignRecord, kind: string, details = {}) => ({
      ok: true as const,
      change: next,
      result: campaignJson(next),
      ...campaignTrace(campaign.campaignId, kind, details),
      announce: [campaignChanged(next)],
    });
    switch (command.command) {
      case "update": {
        const { title = campaign.title, description = campaign.description } = command;
        if (command.title === undefined && command.description === undefined) {
          return reject("bad_request", "Send a title or a description to change.");
        }
        const change = { title: title.trim(), description };
        return saved(changedCampaign(campaign, now, "content", change), "campaign_updated", {
          from: { title: campaign.title },
        });
      }
      case "archive": {
        const change = { status: "archived", archivedAt: now.toISOString() } as const;
        return saved(changedCampaign(campaign, now, "access", change), "campaign_archived");
      }
      case "recover": {
        if (campaign.status === "active") return reject("conflict", "The campaign is not archived.");
        const change = { status: "active", archivedAt: null } as const;
        return saved(changedCampaign(campaign, now, "access", change), "campaign_recovered");
      }
    }
  },
  save: (tx, { campaign }, next) => saveCampaign(tx, campaign, next),
};

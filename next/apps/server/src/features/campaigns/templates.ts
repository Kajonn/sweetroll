import { randomUUID } from "node:crypto";
import type {
  CampaignTemplate,
  Lifecycle,
  TemplateAudience,
  TemplateContentInput,
  TemplateGrants,
} from "@sweetroll/contracts";
import { resolveTemplateBase, type TemplateContent, templateBases } from "@sweetroll/rules";
import type { SystemPackageV1 } from "@sweetroll/rules/package";
import type { ObjectTemplateV1, TemplateKind } from "@sweetroll/rules/schema";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  type Rejection,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import type { After } from "../../platform/pages.ts";
import { campaignRights, isGm, previewReach, reachOf } from "../../policy/campaigns.ts";
import type { CharacterServices } from "../characters/services.ts";
import { notFound } from "../systems/services.ts";
import { templateChanged } from "./changes.ts";
import {
  campaignTrace,
  enterCampaign,
  inCampaign,
  type OnCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import { activeMembers, type OpenCampaign, openCampaign } from "./records.ts";
import {
  countTemplates,
  findTemplate,
  listTemplates,
  saveTemplate,
  type TemplateRecord,
  templateJson,
} from "./template-records.ts";

// A campaign's own items, spells, abilities and effects. GMs write them; who
// sees them is up to each template.

export const MAX_TEMPLATES = 500;
const TOO_MANY: Rejection = reject("too_large", `A campaign holds at most ${MAX_TEMPLATES} templates.`);

/** What the rules make of the content that a GM sends, or why they cannot. */
function contentOf(
  rules: SystemPackageV1,
  { composition }: OpenCampaign["campaign"],
  kind: TemplateKind,
  { defaultValues, ...text }: TemplateContentInput,
  baseTemplateId: string | undefined,
): TemplateContent | Rejection {
  const name = text.name.trim();
  if (name === "") return reject("bad_request", "Give the template a name.");
  if (kind !== "item" && text.defaultQuantity !== undefined) {
    return reject("bad_request", "Only items come in a quantity.");
  }
  if (baseTemplateId === undefined) {
    return defaultValues === undefined
      ? { ...text, name }
      : reject("bad_request", "Only a template made from one of the system's has values of its own.");
  }
  if (rules.versionId !== composition.systemVersionId) {
    return reject("conflict", "The campaign's rules changed. Reload and try again.");
  }
  if (resolveTemplateBase(rules, baseTemplateId, kind, defaultValues ?? {}) === undefined) {
    return reject(
      "bad_request",
      "The template cannot be made from this one: the system has none like it, no character can use it, or a value does not fit its field.",
    );
  }
  const base = {
    versionId: rules.versionId,
    packageChecksum: rules.integrity.checksum,
    templateId: baseTemplateId,
  };
  return { ...text, name, ...(defaultValues && { defaultValues }), base };
}

type Sharing = { readonly audience: TemplateAudience; readonly grants: TemplateGrants };

/** Who may be named: players, each in the membership they have now. */
async function findPlayers(
  tx: Queryable,
  campaignId: string,
  grants: TemplateGrants,
): Promise<TemplateGrants> {
  const members = await activeMembers(
    tx,
    campaignId,
    grants.map(({ userId }) => userId),
  );
  return [...members].flatMap(([userId, { role, generation }]) =>
    role === "player" ? [{ userId, generation }] : [],
  );
}

function sharingOf({ audience, grants }: Sharing, players: TemplateGrants): Sharing | Rejection {
  if ((audience === "selected_players") !== grants.length > 0) {
    return reject("bad_request", "Name players when the template is for selected players, and only then.");
  }
  const generations = new Map(players.map(({ userId, generation }) => [userId, generation]));
  const named = grants.map(({ userId, generation }) => ({ userId: userId.toLowerCase(), generation }));
  if (
    new Set(named.map(({ userId }) => userId)).size !== named.length ||
    named.some(({ userId, generation }) => generations.get(userId) !== generation)
  ) {
    return reject("bad_request", "Only players who are in the campaign now can be named, each once.");
  }
  return { audience, grants: named.sort((a, b) => (a.userId < b.userId ? -1 : 1)) };
}

/** What a change of a template leaves behind. The table is told of what all of it sees. */
export const templateTrace = (template: TemplateRecord, change: string, before?: TemplateRecord) => {
  const { campaignId, templateId, audience } = template;
  return {
    ...campaignTrace(campaignId, `template_${change}`, { templateId }),
    activity:
      audience === "all_players" && ["create", "update", "archive", "recover"].includes(change)
        ? [{ kind: `template_${change}`, campaignId }]
        : [],
    announce: [templateChanged(template, before)],
  };
};

export type CreateTemplate = OnCampaign & {
  readonly kind: TemplateKind;
  readonly audience?: TemplateAudience | undefined;
  readonly grants?: TemplateGrants | undefined;
  readonly baseTemplateId?: string | undefined;
  readonly content: TemplateContentInput;
};
type NewTemplate = {
  readonly request: CreateTemplate;
  readonly templateId: string;
  readonly rules: SystemPackageV1;
};
type Creating = OpenCampaign & { readonly players: TemplateGrants; readonly count: number };

/** A new template at its first revision. */
export const newTemplate = (
  template: Omit<TemplateRecord, "status" | "revision" | "contentRevision" | "createdAt" | "updatedAt">,
  now: Date,
): TemplateRecord => ({
  ...template,
  status: "active",
  revision: 1,
  contentRevision: 1,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
});

export const refuseCrowded = (count: number): Rejection | undefined =>
  count < MAX_TEMPLATES ? undefined : TOO_MANY;

const createFeature: Feature<NewTemplate, Creating, TemplateRecord, CampaignTemplate> = {
  ...inCampaign,
  kind: "template.create",
  receiptInput: ({ request }) => request,
  async load(tx, { request }, principal) {
    // Alone, so that two at once do not make one too many.
    const open = await openCampaign(tx, principal, request.campaignId, "alone");
    if (open === undefined) return undefined;
    const { campaignId } = open.campaign;
    const players = await findPlayers(tx, campaignId, request.grants ?? []);
    return { ...open, players, count: await countTemplates(tx, campaignId) };
  },
  decide(open, { request, templateId, rules }, { principal, now }) {
    const refused = refuseNotGm(open) ?? refuseClosed(open) ?? refuseCrowded(open.count);
    if (refused !== undefined) return refused;
    const { campaign, players } = open;
    const { kind, audience = "all_players", grants = [] } = request;
    const sharing = sharingOf({ audience, grants }, players);
    if ("ok" in sharing) return sharing;
    const content = contentOf(rules, campaign, kind, request.content, request.baseTemplateId);
    if ("ok" in content) return content;
    const { campaignId } = campaign;
    const creatorId = principal.userId;
    const template = newTemplate(
      { templateId, campaignId, creatorId, kind, ...sharing, content, image: null },
      now,
    );
    return {
      ok: true,
      change: template,
      result: templateJson(template),
      ...templateTrace(template, "create"),
    };
  },
  async save(tx, _open, template) {
    await saveTemplate(tx, template);
  },
};

/** The rules that a campaign's templates are made from: the system's own, without extensions. */
async function rulesFor(
  services: CharacterServices,
  { campaign }: OpenCampaign,
): Promise<CommandResult<SystemPackageV1>> {
  const rules = await services.packages.loadSystem(campaign.composition.systemVersionId);
  return rules === null ? notFound : { ok: true, replayed: false, result: rules };
}

export async function createTemplate(
  services: CharacterServices,
  principal: Principal,
  request: CreateTemplate,
  meta: CommandMeta,
): Promise<CommandResult<CampaignTemplate>> {
  const entered = await enterCampaign(services.pool, principal, request.campaignId);
  if (!entered.ok) return entered;
  const rules = await rulesFor(services, entered.result);
  if (!rules.ok) return rules;
  const command = { request, templateId: randomUUID(), rules: rules.result };
  return runCommand(services.kernel, createFeature, principal, command, meta);
}

type OnTemplate = OnCampaign & { readonly templateId: string };
export type WithTemplate = OpenCampaign & { readonly template: TemplateRecord };

/** A template with its campaign, for a member who sees it. Of an archived one only GMs know. */
export async function openTemplate(
  tx: Queryable,
  principal: Principal,
  target: OnTemplate,
  { lock = false } = {},
): Promise<WithTemplate | undefined> {
  const open = await openCampaign(tx, principal, target.campaignId, lock ? "shared" : undefined);
  if (open === undefined) return undefined;
  const reader = { reach: reachOf("template", open.seat.role), userId: principal.userId };
  const template = await findTemplate(tx, target, reader, lock ? "UPDATE" : undefined);
  if (template === undefined || (template.status === "archived" && !isGm(open.seat.role))) return undefined;
  return { ...open, template };
}

export type ChangeTemplate = OnTemplate &
  (
    | { readonly command: "update"; readonly content: TemplateContentInput }
    | { readonly command: "archive" | "recover" }
    | ({ readonly command: "share" } & Sharing)
  );
type Changing = { readonly request: ChangeTemplate; readonly rules: SystemPackageV1 };

export const refuseShelved = ({ status }: TemplateRecord): Rejection | undefined =>
  status === "active" ? undefined : reject("conflict", "The template is archived. Recover it first.");

/** The next revision of a template. */
export const changedTemplate = (
  template: TemplateRecord,
  now: Date,
  change: Partial<TemplateRecord>,
): TemplateRecord => ({
  ...template,
  ...change,
  revision: template.revision + 1,
  updatedAt: now.toISOString(),
});

const changeFeature: Feature<
  Changing,
  WithTemplate & { readonly players: TemplateGrants },
  TemplateRecord,
  CampaignTemplate
> = {
  ...inCampaign,
  kind: "template.change",
  receiptInput: ({ request }) => request,
  revision: ({ template }) => template.revision,
  async load(tx, { request }, principal) {
    const open = await openTemplate(tx, principal, request, { lock: true });
    if (open === undefined) return undefined;
    const grants = request.command === "share" ? request.grants : [];
    return { ...open, players: await findPlayers(tx, open.campaign.campaignId, grants) };
  },
  decide(open, { request, rules }, { now }) {
    const { campaign, template, players } = open;
    const refused =
      refuseNotGm(open) ??
      refuseClosed(open) ??
      (request.command === "recover" ? undefined : refuseShelved(template));
    if (refused !== undefined) return refused;
    const changed = (change: Partial<TemplateRecord>) => {
      const next = changedTemplate(template, now, change);
      const trace = templateTrace(next, request.command, template);
      return { ok: true as const, change: next, result: templateJson(next), ...trace };
    };
    switch (request.command) {
      case "update": {
        const base = template.content.base?.templateId;
        const content = contentOf(rules, campaign, template.kind, request.content, base);
        if ("ok" in content) return content;
        return changed({ content, contentRevision: template.contentRevision + 1 });
      }
      case "archive":
        return changed({ status: "archived" });
      case "recover":
        if (template.status === "active") return reject("conflict", "The template is not archived.");
        return changed({ status: "active" });
      case "share": {
        const sharing = sharingOf(request, players);
        return "ok" in sharing ? sharing : changed(sharing);
      }
    }
  },
  async save(tx, _open, template) {
    await saveTemplate(tx, template);
  },
};

export async function changeTemplate(
  services: CharacterServices,
  principal: Principal,
  request: ChangeTemplate,
  meta: CommandMeta,
): Promise<CommandResult<CampaignTemplate>> {
  const entered = await enterCampaign(services.pool, principal, request.campaignId);
  if (!entered.ok) return entered;
  const rules = await rulesFor(services, entered.result);
  if (!rules.ok) return rules;
  return runCommand(services.kernel, changeFeature, principal, { request, rules: rules.result }, meta);
}

const readerOf = ({ seat }: OpenCampaign) => (isGm(seat.role) ? "gm" : "player");

export async function readTemplate(
  tx: Queryable,
  principal: Principal,
  target: OnTemplate,
): Promise<CommandResult<CampaignTemplate>> {
  const open = await openTemplate(tx, principal, target);
  if (open === undefined || !campaignRights(principal, open.seat.role).read) return notFound;
  return { ok: true, replayed: false, result: templateJson(open.template, readerOf(open)) };
}

type TemplatePage = { items: CampaignTemplate[]; last: string[] | null };

export type ListTemplates = OnCampaign & {
  readonly status?: Lifecycle | undefined;
  readonly kind?: TemplateKind | undefined;
};

export async function listCampaignTemplates(
  tx: Queryable,
  principal: Principal,
  { campaignId, status = "active", kind }: ListTemplates,
  page: After,
): Promise<CommandResult<TemplatePage>> {
  const entered = await enterCampaign(tx, principal, campaignId, status === "archived" ? "gm" : "member");
  if (!entered.ok) return entered;
  const open = entered.result;
  const query = {
    campaignId: open.campaign.campaignId,
    reach: reachOf("template", open.seat.role),
    userId: principal.userId,
    status,
    kind,
  };
  const { items, last } = await listTemplates(tx, query, page);
  const shown = items.map((template) => templateJson(template, readerOf(open)));
  return { ok: true, replayed: false, result: { items: shown, last } };
}

/** The templates as a player sees them. */
export async function previewTemplates(
  tx: Queryable,
  principal: Principal,
  { campaignId, targetUserId }: OnCampaign & { readonly targetUserId: string },
  page: After,
): Promise<CommandResult<TemplatePage>> {
  const entered = await enterCampaign(tx, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const { campaign } = entered.result;
  const userId = targetUserId.toLowerCase();
  const seat = (await activeMembers(tx, campaign.campaignId, [userId])).get(userId);
  if (seat?.role !== "player") return failure("not_found", "This person is not a player of the campaign.");
  const reach = previewReach("template", seat.role);
  const query = { campaignId: campaign.campaignId, reach, userId, status: "active" } as const;
  const { items, last } = await listTemplates(tx, query, page);
  const shown = items.map((template) => templateJson(template, "player"));
  return { ok: true, replayed: false, result: { items: shown, last } };
}

export async function listBases(
  services: CharacterServices,
  principal: Principal,
  campaignId: string,
): Promise<CommandResult<ObjectTemplateV1[]>> {
  const entered = await enterCampaign(services.pool, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const rules = await rulesFor(services, entered.result);
  return rules.ok ? { ...rules, result: templateBases(rules.result) } : rules;
}

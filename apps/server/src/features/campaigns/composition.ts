import type {
  CampaignCompositionCheck,
  CampaignCompositionResult,
  Composition,
  CompositionOptions,
} from "@sweetroll/contracts";
import {
  checkTemplateBaseChange,
  type TemplateBaseChange,
  type TemplateContent,
  type VersionChangeReport,
} from "@sweetroll/rules";
import { comparePackages } from "@sweetroll/rules/authoring";
import {
  type CommandFailure,
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  findReplay,
  type Rejection,
  reject,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { movedCharacter, RULES_ACTIVITY, type RulesStep, UNAVAILABLE } from "../characters/composition.ts";
import { type CharacterRecord, campaignCharacters, saveCharacter } from "../characters/records.ts";
import { type CharacterServices, rulesFailure } from "../characters/services.ts";
import { holdVersions, mayTakeStep, readCompositionOptions, stepTo } from "../systems/composition.ts";
import { campaignChanged, templateChanged } from "./changes.ts";
import {
  campaignTrace,
  changedCampaign,
  enterCampaign,
  type OnCampaign,
  onCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import { type CampaignRecord, type OpenCampaign, openCampaign, saveCampaign } from "./records.ts";
import { allTemplates, saveTemplate, type TemplateRecord } from "./template-records.ts";
import { changedTemplate } from "./templates.ts";

// A campaign, its characters and its templates are on the same rules. They
// move together, and one of them that cannot follow keeps all of them.

export async function readCampaignOptions(
  { pool }: CharacterServices,
  principal: Principal,
  campaignId: string,
): Promise<CommandResult<CompositionOptions>> {
  const entered = await enterCampaign(pool, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const { composition, previousComposition } = entered.result.campaign;
  const options = await readCompositionOptions(pool, principal, composition, previousComposition);
  return { ok: true, replayed: false, result: options };
}

type WithContent = TemplateRecord & { readonly content: TemplateContent };

/** A change of rules that is ready to be tried on whoever is in the campaign. */
type PreparedStep = RulesStep & {
  readonly tryCharacter: (character: CharacterRecord) => VersionChangeReport;
  /** Null for a template that the change leaves alone. */
  readonly tryTemplate: (template: WithContent) => TemplateBaseChange | null;
};

type Prepared =
  | { readonly ok: true; readonly step: PreparedStep }
  | { readonly ok: false; readonly refusal: CommandFailure };

/** Loads and compares the rules, before anything is locked. */
async function prepareStep(
  { pool, runtime, packages }: CharacterServices,
  principal: Principal,
  { composition: current, previousComposition }: CampaignRecord,
  wanted: Composition,
  unavailable: "not_found" | "conflict",
): Promise<Prepared> {
  const step = stepTo(wanted, current, previousComposition);
  if (!step.ok) return { ok: false, refusal: failure(step.refusal.code, step.refusal.message) };
  const { target, change } = step;
  if (!(await mayTakeStep(pool, principal, current, change))) {
    return { ok: false, refusal: failure(unavailable, UNAVAILABLE) };
  }
  const direction = change.kind === "revert" ? "revert" : "upgrade";
  const prepared = await runtime.prepareVersionChange({ from: current, to: target, direction });
  if (!prepared.ok) return { ok: false, refusal: rulesFailure(prepared.error) };
  const tryCharacter = ({ entityDefinitionId, state }: CharacterRecord) =>
    prepared.value({ entityId: entityDefinitionId, state });

  // Templates are made from the system alone, so an extension does not touch them.
  if (current.systemVersionId === target.systemVersionId) {
    return { ok: true, step: { target, change, direction, tryCharacter, tryTemplate: () => null } };
  }
  const [from, to] = await Promise.all([
    packages.loadSystem(current.systemVersionId),
    packages.loadSystem(target.systemVersionId),
  ]);
  if (from === null || to === null) return { ok: false, refusal: failure("not_found", UNAVAILABLE) };
  const findings = direction === "upgrade" ? comparePackages(from, to).findings : [];
  const tryTemplate = ({ kind, content: { base, defaultValues = {} } }: WithContent) =>
    base === undefined
      ? null
      : checkTemplateBaseChange({ from, to, kind, base, defaultValues, direction, findings });
  return { ok: true, step: { target, change, direction, tryCharacter, tryTemplate } };
}

type Everyone = {
  readonly characters: readonly {
    readonly character: CharacterRecord;
    readonly report: VersionChangeReport;
  }[];
  readonly templates: readonly { readonly template: TemplateRecord; readonly moved: TemplateBaseChange }[];
};

/** Tries the step on every character and template of a campaign. */
const tryAll = (
  step: PreparedStep,
  characters: readonly CharacterRecord[],
  templates: readonly TemplateRecord[],
): Everyone => ({
  characters: characters.map((character) => ({ character, report: step.tryCharacter(character) })),
  templates: templates.flatMap((template) => {
    const moved = step.tryTemplate(template);
    return moved === null ? [] : [{ template, moved }];
  }),
});

export async function checkCampaignMove(
  services: CharacterServices,
  principal: Principal,
  { campaignId: wanted }: OnCampaign,
  target: Composition,
): Promise<CommandResult<CampaignCompositionCheck>> {
  const { pool } = services;
  const entered = await enterCampaign(pool, principal, wanted, "gm");
  if (!entered.ok) return entered;
  const { campaign } = entered.result;
  const prepared = await prepareStep(services, principal, campaign, target, "not_found");
  if (!prepared.ok) return prepared.refusal;
  const { campaignId, composition: from, revision } = campaign;
  const { step } = prepared;
  const { characters, templates } = tryAll(
    step,
    await campaignCharacters(pool, campaignId),
    await allTemplates(pool, campaignId),
  );
  const result: CampaignCompositionCheck = {
    revision,
    direction: step.direction,
    change: step.change,
    fromVersionId: from.systemVersionId,
    toVersionId: step.target.systemVersionId,
    from,
    to: step.target,
    ok: characters.every(({ report }) => report.ok) && templates.every(({ moved }) => moved.ok),
    characters: characters.map(({ character, report: { nextState: _nextState, ...report } }) => ({
      characterId: character.characterId,
      name: character.name,
      ok: report.ok,
      report,
    })),
    templates: templates.map(({ template, moved }) => ({
      templateId: template.templateId,
      name: template.content.name,
      ok: moved.ok,
      blockers: moved.blockers,
    })),
  };
  return { ok: true, replayed: false, result };
}

type Move = OnCampaign & { readonly target: Composition; readonly step?: PreparedStep };
type OpenMove = OpenCampaign & {
  readonly characters: readonly CharacterRecord[];
  readonly templates: readonly TemplateRecord[];
  readonly allowed: boolean;
};
type Moved = {
  readonly campaign: CampaignRecord;
  readonly characters: readonly { readonly before: CharacterRecord; readonly after: CharacterRecord }[];
  readonly templates: readonly TemplateRecord[];
};

const blocked = (what: string, reason: string | undefined): Rejection =>
  reject(
    "conflict",
    `${what} cannot follow to these rules${reason === undefined ? "." : `: ${reason}`} Check the rules first to see everything that is in the way.`,
  );

const moveFeature: Feature<Move, OpenMove, Moved, CampaignCompositionResult> = {
  ...onCampaign,
  kind: "campaign.composition",
  receiptInput: ({ step: _step, ...request }) => request,
  async load(tx, { campaignId, step }, principal) {
    const open = await openCampaign(tx, principal, campaignId, "alone");
    if (open === undefined || step === undefined) return undefined;
    const { campaign } = open;
    const characters = await campaignCharacters(tx, campaign.campaignId, { lock: true });
    const templates = await allTemplates(tx, campaign.campaignId, { lock: true });
    // Someone may have closed or deleted the rules since the step was prepared.
    await holdVersions(tx, step.target);
    const allowed = await mayTakeStep(tx, principal, campaign.composition, step.change);
    return { ...open, characters, templates, allowed };
  },
  decide({ characters, templates, allowed, ...open }, { step }, { now }) {
    if (step === undefined) throw new Error("A move has to be prepared first.");
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (!allowed) return reject("conflict", UNAVAILABLE);
    const { campaign } = open;
    const all = tryAll(step, characters, templates);
    const activity = [];
    const audit = [];
    const announce = [];
    const movedCharacters = [];
    for (const { character, report } of all.characters) {
      const { nextState } = report;
      if (!report.ok || nextState === null) return blocked(character.name, report.blockers[0]?.message);
      const { next, trace } = movedCharacter(character, step, { ...report, nextState }, now);
      movedCharacters.push({ before: character, after: next });
      activity.push(...trace.activity);
      audit.push(...trace.audit);
      announce.push(...trace.announce);
    }
    const movedTemplates = [];
    for (const { template, moved } of all.templates) {
      if (moved.next === null) return blocked(template.content.name, moved.blockers[0]?.message);
      const content = { ...template.content, ...moved.next };
      const contentRevision = template.contentRevision + 1;
      movedTemplates.push(changedTemplate(template, now, { content, contentRevision }));
    }
    const next = changedCampaign(campaign, now, "content", {
      composition: step.target,
      previousComposition: step.direction === "upgrade" ? campaign.composition : null,
    });
    const { campaignId, revision } = next;
    const kind = RULES_ACTIVITY[step.change.kind];
    const trace = campaignTrace(campaignId, kind, { from: campaign.composition, to: step.target });
    return {
      ok: true,
      change: { campaign: next, characters: movedCharacters, templates: movedTemplates },
      result: { campaignId, revision, systemVersionId: step.target.systemVersionId },
      activity: [{ kind, campaignId, payload: { change: step.change } }, ...activity],
      audit: [...trace.audit, ...audit],
      announce: [
        campaignChanged(next),
        ...announce,
        ...movedTemplates.map((template) => templateChanged(template)),
      ],
    };
  },
  async save(tx, { campaign }, moved) {
    await saveCampaign(tx, campaign, moved.campaign);
    await saveMoved(tx, moved);
  },
};

async function saveMoved(tx: Queryable, { characters, templates }: Moved): Promise<void> {
  for (const { before, after } of characters) await saveCharacter(tx, before, after);
  for (const template of templates) await saveTemplate(tx, template);
}

export async function moveCampaign(
  services: CharacterServices,
  principal: Principal,
  request: OnCampaign & { readonly target: Composition },
  meta: CommandMeta,
): Promise<CommandResult<CampaignCompositionResult>> {
  const entered = await enterCampaign(services.pool, principal, request.campaignId);
  if (!entered.ok) return entered;
  const replayed = await findReplay<CampaignCompositionResult>(
    services,
    moveFeature,
    principal,
    request,
    meta,
  );
  if (replayed !== undefined) return replayed;
  const refused = refuseNotGm(entered.result) ?? refuseClosed(entered.result);
  if (refused !== undefined) return refused;
  // The step leads away from the rules that were read, so those have to be the ones that are replaced.
  const { campaign } = entered.result;
  if (campaign.revision !== meta.expectedRevision) return staleRevision(campaign.revision);
  const prepared = await prepareStep(services, principal, campaign, request.target, "conflict");
  if (!prepared.ok) return prepared.refusal;
  return runCommand(services.kernel, moveFeature, principal, { ...request, step: prepared.step }, meta);
}

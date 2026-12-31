/**
 * The hand-made half of the parity inventory: which design section each part
 * of the current app implements, and which test proves the rewrite keeps it.
 * `inventory.ts` combines it with what it reads from the current app.
 */
import type { Operation } from "./sources.ts";

/** `/api/v1` routes the current app serves that `public-api-v1.json` leaves out. */
export const UNDOCUMENTED_V1: readonly Operation[] = [
  { method: "GET", path: "/campaigns/{campaignId}/composition-options" },
  { method: "POST", path: "/campaigns/{campaignId}/composition-check" },
  { method: "POST", path: "/campaigns/{campaignId}/composition" },
  { method: "GET", path: "/characters/{characterId}/composition-options" },
  { method: "POST", path: "/characters/{characterId}/composition-check" },
  { method: "POST", path: "/characters/{characterId}/composition" },
  { method: "GET", path: "/systems/{systemId}/extensions" },
  { method: "POST", path: "/systems/{systemId}/extensions" },
  { method: "GET", path: "/extensions/{extensionId}" },
  { method: "PUT", path: "/extensions/{extensionId}/draft" },
  { method: "POST", path: "/extensions/{extensionId}/preview" },
  { method: "POST", path: "/extensions/{extensionId}/publish" },
];

/** Browser operations that the rewrite serves under another `/api/v1` route. */
export const REWRITE_ROUTES: Readonly<Record<string, string>> = {
  "GET /me": "GET /session",
  "GET /me/preferences": "GET /session",
  "PATCH /me/preferences": "PATCH /session/preferences",
  "POST /signout": "DELETE /session",
  "GET /campaigns/{}/physical-rolls/events": "GET /campaigns/{campaignId}/physical-rolls",
  "POST /characters/{}/resources/{}/set": "PUT /characters/{characterId}/resources/{resourceId}",
  // Adding and removing an extension is a change of the campaign's composition.
  "GET /campaigns/{}/extensions": "GET /campaigns/{campaignId}/composition-options",
  "POST /campaigns/{}/extensions": "POST /campaigns/{campaignId}/composition",
  "DELETE /campaigns/{}/extensions/{}": "POST /campaigns/{campaignId}/composition",
};

export type ApiArea = {
  title: string;
  design: readonly string[];
  /** The parity scenario that proves the area: an existing scenario file, or one to write. */
  scenario: string;
  /** Matches a path whose parameter names are blanked (`{}`). */
  match: RegExp;
};

/** In order: the first area that matches a path owns it. */
export const API_AREAS: readonly ApiArea[] = [
  {
    title: "Identity and sessions",
    design: ["3", "13.3", "14"],
    scenario: "identity",
    match: /^\/(me|signout|session)\b/,
  },
  {
    title: "Scenes and paired displays",
    design: ["7.7"],
    scenario: "scenes-and-displays",
    match: /^\/(scenes|displays)\b|\/(scenes|display-codes|display-credentials|displays)\b/,
  },
  { title: "Physical dice", design: ["7.5"], scenario: "physical-dice", match: /\/physical-rolls\b/ },
  {
    title: "System and extension template art",
    design: ["7.8"],
    scenario: "system-images",
    match: /^\/(systems|system-versions)\/\{\}\/templates\/\{\}\/image\b/,
  },
  {
    title: "Images",
    design: ["7.8"],
    scenario: "images",
    match: /\/(image|images|portrait)\b/,
  },
  {
    title: "Extension authoring",
    design: ["6.8"],
    scenario: "extension-authoring",
    match: /^\/extensions\b|^\/systems\/\{\}\/extensions\b/,
  },
  {
    title: "Extensions and composition changes",
    design: ["6.7", "6.8"],
    scenario: "extensions",
    match: /\/(extensions|composition|composition-check|composition-options)\b/,
  },
  { title: "Player proposals", design: ["5.4"], scenario: "item-proposals", match: /\/item-proposals\b/ },
  {
    title: "Campaign item templates",
    design: ["5.4", "6.6"],
    scenario: "campaign-templates",
    match: /\/(item-templates|item-template-preview)\b/,
  },
  {
    title: "Campaign content",
    design: ["7.3", "7.6"],
    scenario: "campaign-content",
    match: /\/content\b|^\/content/,
  },
  {
    title: "Campaign membership and characters",
    design: ["3", "7.1", "9"],
    scenario: "campaign-membership",
    match: /^\/campaigns\/\{\}\/(characters|claimable-characters|members|invitations)\b|^\/invitations\b/,
  },
  { title: "Campaigns", design: ["7.1", "12.3"], scenario: "campaigns", match: /^\/campaigns\b/ },
  {
    title: "Character rolls, pushes and decks",
    design: ["6.4", "7.5"],
    scenario: "dice-pool",
    match: /^\/characters\/\{\}\/(actions|rolls|applicable-rolls|decks)\b/,
  },
  {
    title: "Character entries and reference data",
    design: ["6.1", "6.6"],
    scenario: "rules-data",
    match: /^\/characters\/\{\}\/(entries|templates|reference-data)\b/,
  },
  {
    title: "Fields and resources",
    design: ["6.3"],
    scenario: "resources",
    match: /^\/characters\/\{\}\/(fields|resources)\b/,
  },
  { title: "Characters", design: ["7.4", "12.3"], scenario: "characters", match: /^\/characters\b/ },
  {
    title: "Systems, versions and templates",
    design: ["6.1", "6.5", "6.6"],
    scenario: "system-authoring",
    match: /^\/(systems|system-versions|templates)\b/,
  },
  { title: "API contract", design: ["13.3"], scenario: "public-contract", match: /^\/openapi\.json$/ },
];

/** Planned browser journeys (rewrite plan Section 5.9), each run at 360, 768 and 1280 px. */
export const JOURNEYS = {
  "system-authoring": {
    design: ["5.2", "6"],
    proves:
      "A creator builds, checks and publishes a system with each rules feature, an extension and a theme",
  },
  "player-sheet": {
    design: ["5.3", "7.4", "10.2"],
    proves:
      "A player creates, plays and manages characters: rolls, pushes, resources, portraits and upgrades",
  },
  "gm-setup": {
    design: ["5.1", "5.4", "7.1", "7.3"],
    proves:
      "A GM sets up a campaign: invitations, co-GMs, templates, audiences, proposals and preview as player",
  },
  "multi-user-table": {
    design: ["4.2", "7.2", "7.5"],
    proves:
      "One GM and three players play a session: shared and opposed rolls, decks, play events and visibility",
  },
  offline: {
    design: ["8"],
    proves: "Sheets open, edit and recover offline; tabs coordinate; sign-out removes private copies",
  },
  display: {
    design: ["7.7", "7.8"],
    proves:
      "A GM runs a scene with fog, tokens and a background; the paired display shows only what is revealed",
  },
  "physical-dice": {
    design: ["7.5"],
    proves: "Simulated throws are shared with the permitted audience and replay identically",
  },
} as const;

export type Journey = keyof typeof JOURNEYS;

/** Other proofs: checks inside every journey, the visual baselines, web component tests and the hosted release gates. */
export const OTHER_PROOFS = {
  checks: "Axe, keyboard and overflow checks inside every journey, at three widths, light and dark",
  visual: "The visual baseline set",
  component: "Web component tests",
  hosted: "The browser tests against the container image, behind HTTPS and with a real scanner",
  "server-test": "A server test in `next/apps/server`",
  none: "Test support only; nothing to prove",
} as const;

export type Proof = Journey | keyof typeof OTHER_PROOFS;

export type OtherRoute = Operation & { keptAs: string; design: readonly string[]; proof: string };

/** Routes the current app serves that neither OpenAPI file lists. */
export const OTHER_ROUTES: readonly OtherRoute[] = [
  { method: "GET", path: "/health/live", keptAs: "same", design: ["15"], proof: "server-test" },
  { method: "GET", path: "/health/ready", keptAs: "same", design: ["12.5", "15"], proof: "server-test" },
  { method: "GET", path: "/metrics", keptAs: "same, token-protected", design: ["15"], proof: "server-test" },
  {
    method: "POST",
    path: "/dev/signin",
    keptAs: "same, development only",
    design: ["14"],
    proof: "identity",
  },
  {
    method: "GET",
    path: "/dev/signin/codes",
    keptAs: "same, development only",
    design: ["14"],
    proof: "identity",
  },
  {
    method: "GET",
    path: "/me/personal-tokens",
    keptAs: "GET /api/v1/personal-tokens",
    design: ["13.3"],
    proof: "identity",
  },
  {
    method: "POST",
    path: "/me/personal-tokens",
    keptAs: "POST /api/v1/personal-tokens",
    design: ["13.3"],
    proof: "identity",
  },
  {
    method: "DELETE",
    path: "/me/personal-tokens/{tokenId}",
    keptAs: "DELETE /api/v1/personal-tokens/{tokenId}",
    design: ["13.3"],
    proof: "identity",
  },
  {
    method: "POST",
    path: "/__test/reset-rate-limits",
    keptAs: "test servers only",
    design: ["16.1"],
    proof: "none",
  },
  {
    method: "GET",
    path: "/*",
    keptAs: "the web client and its service worker",
    design: ["8", "11"],
    proof: "hosted",
  },
];

/** The design sections each existing scenario file exercises. */
export const SCENARIO_DESIGN: Readonly<Record<string, readonly string[]>> = {
  "campaign-content": ["7.3"],
  "campaign-images": ["7.7", "7.8"],
  "campaign-isolation": ["7.1", "9"],
  "campaign-membership": ["7.1", "7.4", "12.3"],
  "campaign-templates": ["5.4", "7.8"],
  campaigns: ["7.1", "7.5", "12.3"],
  "card-decks": ["6.4"],
  "character-composition": ["6.7", "6.8"],
  "character-images": ["7.8"],
  "character-play": ["6.1", "6.4"],
  characters: ["7.4", "12.3"],
  "custom-dice": ["6.4"],
  "dice-pool": ["6.4"],
  "dynamic-pools": ["6.4"],
  "ember-trail": ["16.2"],
  "extension-authoring": ["6.8"],
  extensions: ["6.8"],
  identity: ["3", "13.3"],
  knave: ["16.2"],
  "opposed-rolls": ["7.5"],
  "physical-dice": ["7.5"],
  resources: ["6.3"],
  "public-contract": ["13.3"],
  "rules-data": ["6.1"],
  "rules-grammar": ["6.4"],
  "rules-outcomes": ["6.4"],
  "scenes-and-displays": ["7.7"],
  "system-authoring": ["6.5", "6.6"],
  "system-images": ["7.8"],
};

type Mapped = { design: string; proof: Proof };
const at = (design: string, proof: Proof): Mapped => ({ design, proof });

/**
 * The browser tests of the rewrite (`apps/web/tests`) that prove what a
 * test file of the current app proves. A file is listed when nothing of it is
 * left to prove.
 */
export const PROVED_IN_REWRITE: Readonly<Record<string, readonly string[]>> = {
  "e2e/acceptance.spec.ts": ["creator", "systems"],
  "e2e/campaignAccessibility.spec.ts": [
    "campaign-characters",
    "display",
    "members",
    "notes",
    "scenes",
    "session",
  ],
  "e2e/campaignDerivedTemplates.spec.ts": ["campaign-items", "push", "table"],
  "e2e/campaignJourney.spec.ts": ["campaign-activity", "campaign-characters", "members", "notes", "session"],
  "e2e/campaignProposals.spec.ts": ["campaign-items", "table"],
  "e2e/campaignPush.spec.ts": ["table-rolls"],
  "e2e/campaignTemplates.spec.ts": ["campaign-items", "session", "table"],
  "e2e/campaignVisibility.spec.ts": ["members", "notes", "session"],
  "e2e/cardDecks.spec.ts": ["builder-dice", "session", "table-rolls"],
  "e2e/character-sheet.spec.ts": ["journey"],
  "e2e/characterReadOnlyMessages.spec.ts": ["privacy", "sync"],
  "e2e/characterReadPath.spec.ts": ["privacy", "sync", "table"],
  "e2e/clientNavigation.spec.ts": ["shell"],
  "e2e/compactNavigation.spec.ts": ["session", "shell"],
  "e2e/configurablePush.spec.ts": ["builder-dice", "creator", "play", "push"],
  "e2e/creatorToCharacter.spec.ts": ["creator", "builder", "builder-sheet"],
  "e2e/customDice.spec.ts": ["creator", "table-rolls"],
  "e2e/dicePoolReliability.spec.ts": ["creator"],
  "e2e/dynamicObjects.spec.ts": ["builder-items", "creator", "play"],
  "e2e/dynamicPools.spec.ts": ["creator", "table-rolls"],
  "e2e/extensionAccessibility.spec.ts": ["builder-extension", "manage"],
  "e2e/extensionAuthoring.spec.ts": ["builder-extension", "manage"],
  "e2e/extensionsAcceptance.spec.ts": ["builder-extension", "campaign-settings", "manage", "table"],
  "e2e/gmCoGmConflict.spec.ts": ["notes", "session"],
  "e2e/gmSessionJourney.spec.ts": ["campaign-characters", "notes", "session"],
  "e2e/gmSetupJourney.spec.ts": ["campaign-settings", "members", "session"],
  "e2e/guiDisclosure.spec.ts": ["creator"],
  "e2e/namedDiceGroups.spec.ts": ["builder-dice", "creator", "play"],
  "e2e/npcListJourney.spec.ts": ["campaign-characters", "session"],
  "e2e/opposedRolls.spec.ts": ["builder-dice", "table-rolls"],
  "e2e/physicalDice.spec.ts": ["dice", "dice-table"],
  "e2e/physicalDiceAcceptance.spec.ts": ["dice", "dice-table"],
  "e2e/playEvents.spec.ts": ["campaign-activity", "session"],
  "e2e/playerJourney.spec.ts": ["journey", "library", "manage"],
  "e2e/playerLibrary.spec.ts": ["library"],
  "e2e/playerShell.spec.ts": ["shell"],
  "e2e/previewAsPlayer.spec.ts": ["campaign-items", "notes"],
  "e2e/pushResourcePlaceholder.spec.ts": ["push"],
  "e2e/pushTransitions.spec.ts": ["play", "push", "table-rolls"],
  "e2e/resourceEditing.spec.ts": ["journey", "play", "session", "sync"],
  "e2e/rulesData.spec.ts": ["creator", "table-rolls"],
  "e2e/rulesEdgeStates.spec.ts": ["creator", "table-rolls"],
  "e2e/rulesGrammar.spec.ts": ["creator", "table-rolls"],
  "e2e/rulesOutcomes.spec.ts": ["creator", "table-rolls"],
  "e2e/sceneDisplayJourney.spec.ts": ["display", "scenes"],
  "e2e/sceneFogBrush.spec.ts": ["scene-editor", "scenes"],
  "e2e/sceneImageTokens.spec.ts": ["display", "scene-editor", "scenes"],
  "e2e/sceneTokenGestures.spec.ts": ["scene-editor"],
  "e2e/sceneVisualControls.spec.ts": ["display", "scene-editor", "scenes"],
  "e2e/smoke.spec.ts": ["shell"],
  "e2e/systemVersionUpgrade.spec.ts": ["campaign-settings", "manage"],
  "e2e/tableJourney.spec.ts": ["creator", "session", "table"],
  "e2e/templateAudiences.spec.ts": ["campaign-items"],
  "e2e/visual.spec.ts": ["builder", "pictures"],
  "hosted/characterPortraits.spec.ts": ["manage", "portrait"],
  "hosted/deploymentSmoke.spec.ts": ["shell"],
  "hosted/g9-artifact.spec.ts": ["deployed"],
  "hosted/g9-display.spec.ts": ["display", "scenes"],
  "hosted/g9-handoff.spec.ts": ["display"],
  "hosted/g9-recovery.spec.ts": ["manage", "privacy", "sync"],
  "hosted/g9.spec.ts": ["large-text"],
  "hosted/imageFoundation.spec.ts": ["deployed"],
  "hosted/itemImages.spec.ts": ["builder-items", "campaign-items", "manage"],
  "hosted/physicalDice.spec.ts": ["dice", "dice-replay", "dice-table"],
  "hosted/playEvents.spec.ts": ["campaign-activity", "dice-table", "session"],
  "hosted/sceneBackgrounds.spec.ts": ["scene-editor", "scenes"],
  "hosted/systemThemes.spec.ts": ["builder", "stories"],
  "offline/applied-unseen.spec.ts": ["sync"],
  "offline/campaignDerivedTemplates.spec.ts": ["push", "table", "table-offline"],
  "offline/campaignProposals.spec.ts": ["campaign-items", "table"],
  "offline/campaignTemplates.spec.ts": ["table-offline"],
  "offline/character.spec.ts": ["journey", "manage", "sync"],
  "offline/coordination.spec.ts": ["sync"],
  "offline/multiUserJourney.spec.ts": ["adventure"],
  "offline/namedGroups.spec.ts": ["push"],
  "offline/offline.spec.ts": ["offline"],
  "offline/privacy.spec.ts": ["privacy", "shell", "sync"],
  "offline/pushRecovery.spec.ts": ["push"],
  "offline/pushWorkerUpdate.spec.ts": ["offline", "push"],
  "offline/resourceEditing.spec.ts": ["journey", "sync"],
  "offline/templateAudiences.spec.ts": ["table-offline"],
  "offline/update.spec.ts": ["offline"],
  "physical-dice/replay.spec.ts": ["dice-replay"],
};

/** Every Playwright spec file under `web/tests`. */
export const BROWSER_TESTS: Readonly<Record<string, Mapped>> = {
  "e2e/acceptance.spec.ts": at("6.5", "system-authoring"),
  "e2e/campaignAccessibility.spec.ts": at("10.4", "checks"),
  "e2e/campaignDerivedTemplates.spec.ts": at("5.4", "gm-setup"),
  "e2e/campaignJourney.spec.ts": at("5.3", "multi-user-table"),
  "e2e/campaignProposals.spec.ts": at("5.4", "gm-setup"),
  "e2e/campaignPush.spec.ts": at("7.5", "multi-user-table"),
  "e2e/campaignTemplates.spec.ts": at("5.4", "gm-setup"),
  "e2e/campaignVisibility.spec.ts": at("7.3", "multi-user-table"),
  "e2e/cardDecks.spec.ts": at("6.4", "multi-user-table"),
  "e2e/character-sheet.spec.ts": at("10.2", "player-sheet"),
  "e2e/characterReadOnlyMessages.spec.ts": at("8", "player-sheet"),
  "e2e/characterReadPath.spec.ts": at("8", "offline"),
  "e2e/clientNavigation.spec.ts": at("4", "component"),
  "e2e/compactNavigation.spec.ts": at("10.1", "component"),
  "e2e/configurablePush.spec.ts": at("6.4", "system-authoring"),
  "e2e/creatorToCharacter.spec.ts": at("5.2", "system-authoring"),
  "e2e/customDice.spec.ts": at("6.4", "system-authoring"),
  "e2e/dicePoolReliability.spec.ts": at("6.4", "system-authoring"),
  "e2e/dynamicObjects.spec.ts": at("6.6", "system-authoring"),
  "e2e/dynamicPools.spec.ts": at("6.4", "system-authoring"),
  "e2e/extensionAccessibility.spec.ts": at("6.8", "checks"),
  "e2e/extensionAuthoring.spec.ts": at("6.8", "system-authoring"),
  "e2e/extensionsAcceptance.spec.ts": at("6.8", "gm-setup"),
  "e2e/gmCoGmConflict.spec.ts": at("4.2", "gm-setup"),
  "e2e/gmSessionJourney.spec.ts": at("7.2", "multi-user-table"),
  "e2e/gmSetupJourney.spec.ts": at("5.1", "gm-setup"),
  "e2e/guiDisclosure.spec.ts": at("4.1", "component"),
  "e2e/namedDiceGroups.spec.ts": at("6.4", "system-authoring"),
  "e2e/npcListJourney.spec.ts": at("6.1", "gm-setup"),
  "e2e/opposedRolls.spec.ts": at("7.5", "multi-user-table"),
  "e2e/physicalDice.spec.ts": at("7.5", "physical-dice"),
  "e2e/physicalDiceAcceptance.spec.ts": at("7.5", "physical-dice"),
  "e2e/playEvents.spec.ts": at("7.5", "multi-user-table"),
  "e2e/playerJourney.spec.ts": at("5.3", "player-sheet"),
  "e2e/playerLibrary.spec.ts": at("7.4", "player-sheet"),
  "e2e/playerShell.spec.ts": at("10.2", "player-sheet"),
  "e2e/previewAsPlayer.spec.ts": at("9", "gm-setup"),
  "e2e/pushResourcePlaceholder.spec.ts": at("6.4", "player-sheet"),
  "e2e/pushTransitions.spec.ts": at("6.4", "player-sheet"),
  "e2e/resourceEditing.spec.ts": at("6.3", "player-sheet"),
  "e2e/rulesData.spec.ts": at("6.4", "system-authoring"),
  "e2e/rulesEdgeStates.spec.ts": at("6.5", "system-authoring"),
  "e2e/rulesGrammar.spec.ts": at("6.4", "system-authoring"),
  "e2e/rulesOutcomes.spec.ts": at("6.4", "system-authoring"),
  "e2e/sceneDisplayJourney.spec.ts": at("7.7", "display"),
  "e2e/sceneFogBrush.spec.ts": at("7.7", "display"),
  "e2e/sceneImageTokens.spec.ts": at("7.7", "display"),
  "e2e/sceneTokenGestures.spec.ts": at("7.7", "display"),
  "e2e/sceneVisualControls.spec.ts": at("7.7", "display"),
  "e2e/smoke.spec.ts": at("4", "component"),
  "e2e/systemVersionUpgrade.spec.ts": at("6.7", "player-sheet"),
  "e2e/tableJourney.spec.ts": at("5.3", "multi-user-table"),
  "e2e/templateAudiences.spec.ts": at("7.3", "gm-setup"),
  "e2e/visual.spec.ts": at("10.5", "visual"),
  "hosted/characterPortraits.spec.ts": at("7.8", "hosted"),
  "hosted/deploymentSmoke.spec.ts": at("17.10", "hosted"),
  "hosted/g9-artifact.spec.ts": at("17.10", "hosted"),
  "hosted/g9-display.spec.ts": at("7.7", "hosted"),
  "hosted/g9-handoff.spec.ts": at("14.1", "hosted"),
  "hosted/g9-recovery.spec.ts": at("8", "hosted"),
  "hosted/g9.spec.ts": at("10.4", "hosted"),
  "hosted/imageFoundation.spec.ts": at("7.8", "hosted"),
  "hosted/itemImages.spec.ts": at("7.8", "hosted"),
  "hosted/physicalDice.spec.ts": at("7.5", "hosted"),
  "hosted/playEvents.spec.ts": at("7.5", "hosted"),
  "hosted/sceneBackgrounds.spec.ts": at("7.8", "hosted"),
  "hosted/systemThemes.spec.ts": at("10.5", "hosted"),
  "offline/applied-unseen.spec.ts": at("8", "offline"),
  "offline/campaignDerivedTemplates.spec.ts": at("8", "offline"),
  "offline/campaignProposals.spec.ts": at("8", "offline"),
  "offline/campaignTemplates.spec.ts": at("8", "offline"),
  "offline/character.spec.ts": at("8", "offline"),
  "offline/coordination.spec.ts": at("8", "offline"),
  "offline/multiUserJourney.spec.ts": at("5.3", "multi-user-table"),
  "offline/namedGroups.spec.ts": at("8", "offline"),
  "offline/offline.spec.ts": at("8", "offline"),
  "offline/privacy.spec.ts": at("14.1", "offline"),
  "offline/pushRecovery.spec.ts": at("8", "offline"),
  "offline/pushWorkerUpdate.spec.ts": at("8", "offline"),
  "offline/resourceEditing.spec.ts": at("8", "offline"),
  "offline/templateAudiences.spec.ts": at("8", "offline"),
  "offline/update.spec.ts": at("8", "offline"),
  "physical-dice/replay.spec.ts": at("7.5", "physical-dice"),
};

/** What building the inventory found in the current app. */
export const FINDINGS: readonly string[] = [
  "`public-api-v1.json` lists none of the twelve extension and composition routes of `/api/v1`: `scripts/generate-system-contracts.ts` builds the public API without its extensions module. They are listed above as undocumented.",
  "The production web build asks `GET /dev/signin/codes` on every load to detect the acceptance-only test sign-in; it is one of the eight calls of a sheet open (`docs/acceptance/rewrite-baseline-2026-12-28.md`).",
  "Fifteen browser operations have no `/api/v1` route. Under decision W3 the rewrite serves them all under `/api/v1`: at the same path, or by the route that the table names.",
];

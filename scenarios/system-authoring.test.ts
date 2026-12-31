import { randomUUID } from "node:crypto";
import { calculatePackageChecksum } from "@sweetroll/rules/authoring";
import { d20Document } from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1, SystemExportV1 } from "@sweetroll/rules/schema";
import { expect } from "vitest";
import { emberTrailDocument } from "./fixtures/ember-trail/document.ts";
import { type ScenarioActor, scenario } from "./runner.ts";

/**
 * A creator's whole work through public API v1: drafts, validation, preview,
 * publishing, versions, export, import, cloning, sharing, archiving and
 * deletion. Each scenario stays inside the per-minute publish and validate
 * budgets of one account, so it also runs where budgets cannot be reset.
 */
type Assessment = {
  valid: boolean;
  diagnostics: Array<{ code: string; path: string; message: string; severity: string }>;
};
type Version = {
  systemId: string;
  versionId: string;
  semanticVersion: string;
  checksum: string;
  releaseNotes: string;
  lifecycle: string;
};
type System = { systemId: string; name: string; access: string; lifecycle: string };
type Workspace = {
  system: System;
  draft: { revision: number; document: SystemDocumentV1 };
  versions: Version[];
  assessment: Assessment;
};
type Page = { systems: System[]; nextCursor: string | null };

const creatorScopes = ["systems:read", "systems:write", "characters:read"] as const;

const createBlank = (creator: ScenarioActor, name: string) =>
  creator.command<Workspace>("POST /systems", { name }, 201);

/** Creates a system holding `document` as its draft. */
async function draftOf(
  creator: ScenarioActor,
  document: SystemDocumentV1,
): Promise<{ systemId: string; revision: number }> {
  const { system, draft } = await createBlank(creator, document.metadata.name);
  const saved = await creator.json<Workspace>(`PUT /systems/${system.systemId}/draft`, {
    document,
    expectedRevision: draft.revision,
  });
  expect(saved.assessment).toEqual({ valid: true, diagnostics: [] });
  return { systemId: system.systemId, revision: saved.draft.revision };
}

const publish = (
  creator: ScenarioActor,
  systemId: string,
  expectedRevision: number,
  semanticVersion = "1.0.0",
  more: object = {},
) =>
  creator.command<Version>(
    `POST /systems/${systemId}/publish`,
    { expectedRevision, semanticVersion, ...more },
    201,
  );

/** The d20 rules without the ancestry choice: valid on its own, breaking after a version that has it. */
function withoutAncestry(): SystemDocumentV1 {
  const document = structuredClone(d20Document);
  for (const entity of document.entities)
    entity.fields = entity.fields.filter((field) => field.id !== "ancestry");
  for (const section of document.sheets[0]!.sections) {
    section.elements = section.elements.filter(
      (element) => !("fieldId" in element) || element.fieldId !== "ancestry",
    );
  }
  return document;
}

/** Structurally sound, but its defense formula reads a field that does not exist. */
function withUnknownField(): SystemDocumentV1 {
  const document = structuredClone(d20Document);
  document.expressions.find((expression) => expression.id === "defense_expr")!.source = "10 + fields.agility";
  return document;
}

/** An exported version without what changes with every publication: its identifiers and the checksum that covers them. */
function rulesOf({
  package: { systemId: _system, versionId: _version, integrity: _integrity, ...rules },
}: SystemExportV1) {
  return rules;
}

scenario(
  "Systems: create, save, check and preview a draft",
  async ({ actor, phase }) => {
    const creator = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);
    const reader = await actor("eve", ["systems:read"]);

    await phase("Create a blank system");
    const idempotencyKey = randomUUID();
    const created = await creator.json<Workspace>("POST /systems", { name: "Wayfarer", idempotencyKey }, 201);
    expect(created).toMatchObject({
      system: { name: "Wayfarer", access: "private", lifecycle: "active" },
      draft: { revision: 1 },
      versions: [],
    });
    const { systemId } = created.system;
    const system = `/systems/${systemId}` as const;
    expect(
      (await creator.json<Workspace>("POST /systems", { name: "Wayfarer", idempotencyKey }, 201)).system
        .systemId,
    ).toBe(systemId);
    await creator.status("POST /systems", 409, { name: "Another name", idempotencyKey });
    await creator.status("POST /systems", 400, { name: "", idempotencyKey: randomUUID() });

    await phase("Save the draft");
    const saved = await creator.json<Workspace>(`PUT ${system}/draft`, {
      expectedRevision: 1,
      document: d20Document,
    });
    expect(saved.draft).toMatchObject({ revision: 2, document: d20Document });
    expect(saved.assessment).toEqual({ valid: true, diagnostics: [] });
    // The system takes the name its document gives.
    expect(saved.system.name).toBe(d20Document.metadata.name);
    const stale = await creator.refused(`PUT ${system}/draft`, 409, {
      expectedRevision: 1,
      document: d20Document,
    });
    expect(stale.latestRevision).toBe(2);
    // Something that is not a system document is refused and changes nothing.
    const garbage = await creator.refused(`PUT ${system}/draft`, 422, {
      expectedRevision: 2,
      document: { schemaVersion: "2.0" },
    });
    expect(garbage.diagnostics.length).toBeGreaterThan(0);
    expect((await creator.json<Workspace>(`GET ${system}`)).draft).toMatchObject({
      revision: 2,
      document: d20Document,
    });

    await phase("Check and preview");
    expect(await creator.json("POST /systems/validate", { document: d20Document })).toEqual({
      valid: true,
      diagnostics: [],
    });
    const invalid = await creator.json<Assessment>("POST /systems/validate", {
      document: withUnknownField(),
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.diagnostics[0]).toMatchObject({
      severity: "error",
      path: expect.stringMatching(/^\/expressions\//),
    });
    const preview = await creator.json<{
      systemId: string;
      sourceRevision: number;
      package: { entities: Array<{ id: string }> };
    }>(`POST ${system}/preview`);
    expect(preview).toMatchObject({ systemId, sourceRevision: 2 });
    expect(preview.package.entities.map((entity) => entity.id)).toEqual(["character"]);

    // An invalid but safe draft is saved with its findings; it can be neither previewed nor published.
    const broken = await creator.json<Workspace>(`PUT ${system}/draft`, {
      expectedRevision: 2,
      document: withUnknownField(),
    });
    expect(broken.draft.revision).toBe(3);
    expect(broken.assessment).toEqual(invalid);
    expect((await creator.json<Workspace>(`GET ${system}`)).assessment).toEqual(invalid);
    expect((await creator.refused(`POST ${system}/preview`, 422)).diagnostics.length).toBeGreaterThan(0);
    await creator.status(`POST ${system}/publish`, 422, {
      expectedRevision: 3,
      semanticVersion: "1.0.0",
      idempotencyKey: randomUUID(),
    });

    await phase("Other people and narrower tokens");
    await stranger.status(`GET ${system}`, 404);
    await stranger.status(`PUT ${system}/draft`, 404, { expectedRevision: 3, document: d20Document });
    await stranger.status(`POST ${system}/preview`, 404);
    await stranger.status(`GET ${system}/versions`, 404);
    expect((await reader.json<Workspace>(`GET ${system}`)).draft.revision).toBe(3);
    await reader.status(`PUT ${system}/draft`, 403, { expectedRevision: 3, document: d20Document });
    await reader.status("POST /systems", 403, { name: "Read only", idempotencyKey: randomUUID() });
  },
  { usesFixture: false },
);

scenario(
  "Systems: publish versions under the version and breaking-change rules",
  async ({ actor, phase }) => {
    const creator = await actor("eve", creatorScopes);
    const second = await actor("dan", creatorScopes);

    await phase("First version");
    const { systemId, revision } = await draftOf(creator, d20Document);
    const system = `/systems/${systemId}` as const;
    const first = {
      expectedRevision: revision,
      semanticVersion: "1.0.0",
      releaseNotes: "First edition",
      idempotencyKey: randomUUID(),
    };
    const v1 = await creator.json<Version>(`POST ${system}/publish`, first, 201);
    expect(v1).toMatchObject({
      systemId,
      semanticVersion: "1.0.0",
      releaseNotes: "First edition",
      lifecycle: "published",
    });
    expect((await creator.json<Version>(`POST ${system}/publish`, first, 201)).versionId).toBe(v1.versionId);

    await phase("A breaking change");
    const changed = await creator.json<Workspace>(`PUT ${system}/draft`, {
      expectedRevision: revision,
      document: withoutAncestry(),
    });
    expect(changed.assessment.valid).toBe(true);
    const next = { expectedRevision: changed.draft.revision };
    const breaking = await creator.refused(`POST ${system}/publish`, 422, {
      ...next,
      semanticVersion: "2.0.0",
      idempotencyKey: randomUUID(),
    });
    expect(breaking.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "breaking_removed_definition",
        path: "/entities/character/fields/ancestry",
      }),
    );
    // Acknowledging it is not enough: the major version must rise too.
    await creator.status(`POST ${system}/publish`, 422, {
      ...next,
      semanticVersion: "1.1.0",
      acknowledgeBreaking: true,
      idempotencyKey: randomUUID(),
    });
    const v2 = await publish(creator, systemId, changed.draft.revision, "2.0.0", {
      acknowledgeBreaking: true,
    });

    await phase("Read and deprecate versions");
    const { versions } = await creator.json<{ versions: Version[] }>(`GET ${system}/versions`);
    expect(versions.map((version) => version.semanticVersion)).toEqual(["2.0.0", "1.0.0"]);
    expect((await creator.json<Workspace>(`GET ${system}`)).versions).toEqual(versions);
    expect(
      await creator.json(`PATCH /system-versions/${v1.versionId}`, { lifecycle: "deprecated" }),
    ).toMatchObject({ versionId: v1.versionId, lifecycle: "deprecated", checksum: v1.checksum });
    // A deprecated version is closed to new use; the later one stays open.
    await creator.status(`GET /system-versions/${v1.versionId}/reference-data`, 404);
    await creator.status(`GET /system-versions/${v2.versionId}/reference-data`, 200);
    await second.status(`PATCH /system-versions/${v2.versionId}`, 404, { lifecycle: "deprecated" });
    await second.status(`POST ${system}/publish`, 404, {
      ...next,
      semanticVersion: "3.0.0",
      idempotencyKey: randomUUID(),
    });

    await phase("Version numbers, stale drafts and archived systems");
    const other = await draftOf(second, d20Document);
    const path = `/systems/${other.systemId}` as const;
    await publish(second, other.systemId, other.revision, "1.0.0");
    await second.status(`POST ${path}/publish`, 409, {
      expectedRevision: other.revision,
      semanticVersion: "1.0.0",
      idempotencyKey: randomUUID(),
    });
    // Unchanged rules may be published again, and numbers need not rise.
    await publish(second, other.systemId, other.revision, "0.9.0");
    await second.status(`POST ${path}/publish`, 409, {
      expectedRevision: other.revision + 1,
      semanticVersion: "1.1.0",
      idempotencyKey: randomUUID(),
    });
    await second.json(`PATCH ${path}`, { lifecycle: "archived" });
    await second.status(`POST ${path}/publish`, 409, {
      expectedRevision: other.revision,
      semanticVersion: "1.1.0",
      idempotencyKey: randomUUID(),
    });
  },
  { usesFixture: false },
);

scenario(
  "Systems: export, import and clone",
  async ({ actor, phase }) => {
    const creator = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);

    await phase("Export a version");
    const { systemId, revision } = await draftOf(creator, emberTrailDocument);
    const { versionId, checksum } = await publish(creator, systemId, revision);
    const exported = await creator.json<SystemExportV1>(`GET /system-versions/${versionId}/export`);
    expect(exported.package.integrity.checksum).toBe(checksum);
    expect(calculatePackageChecksum(exported.package)).toBe(checksum);
    expect(JSON.stringify(exported)).not.toContain(creator.actorId);
    // Being allowed to use a version does not mean being allowed to export or clone it.
    await creator.json(`PUT /systems/${systemId}/sharing`, { access: "public" });
    await stranger.status(`GET /system-versions/${versionId}/reference-data`, 200);
    await stranger.status(`GET /system-versions/${versionId}/export`, 404);
    await stranger.status("POST /systems", 404, {
      source: { kind: "clone", versionId },
      idempotencyKey: randomUUID(),
    });

    await phase("Import it as someone else");
    const importOf = (content: unknown) => ({ source: { kind: "import", content: JSON.stringify(content) } });
    const imported = await stranger.command<Workspace>("POST /systems", importOf(exported), 201);
    expect(imported.system).toMatchObject({ name: "Ember Trail", access: "private" });
    expect(imported.assessment).toEqual({ valid: true, diagnostics: [] });
    expect(imported.versions).toEqual([]);
    const republished = await publish(stranger, imported.system.systemId, imported.draft.revision);
    const again = await stranger.json<SystemExportV1>(`GET /system-versions/${republished.versionId}/export`);
    expect(rulesOf(again)).toEqual(rulesOf(exported));

    await phase("Refuse damaged exports");
    const renamed = structuredClone(exported);
    renamed.package.name = "Changed after export";
    await stranger.refused("POST /systems", 422, { ...importOf(renamed), idempotencyKey: randomUUID() });
    // A matching checksum proves nothing about the rules inside.
    const forged = structuredClone(exported);
    forged.package.sheets[0]!.targetEntityId = "nobody";
    forged.package.integrity.checksum = calculatePackageChecksum(forged.package);
    expect(
      (await stranger.refused("POST /systems", 422, { ...importOf(forged), idempotencyKey: randomUUID() }))
        .diagnostics.length,
    ).toBeGreaterThan(0);
    await stranger.status("POST /systems", 422, {
      source: { kind: "import", content: "not an export" },
      idempotencyKey: randomUUID(),
    });

    await phase("Clone an own version and a starter template");
    const clone = await creator.command<Workspace>(
      "POST /systems",
      { source: { kind: "clone", versionId } },
      201,
    );
    expect(clone.system.systemId).not.toBe(systemId);
    // An import and a clone start from the same draft: formulas in their short form, options filled in from tables.
    expect(clone.draft.document).toEqual(imported.draft.document);
    const { templates } = await stranger.json<{ templates: Array<{ versionId: string; name: string }> }>(
      "GET /templates",
    );
    // The names do not say "Template: ", since people play on these systems directly.
    const names = templates.map(({ name }) => name.replace(/^Template: /, ""));
    expect(names).toEqual(["d20", "PbtA 2d6", "d6 success pool"]);
    const starter = await stranger.command<Workspace>(
      "POST /systems",
      { source: { kind: "clone", versionId: templates[0]!.versionId } },
      201,
    );
    expect(starter.draft.document).toEqual(d20Document);
    await stranger.status("POST /systems", 404, {
      source: { kind: "clone", versionId: randomUUID() },
      idempotencyKey: randomUUID(),
    });
  },
  { usesFixture: false },
);

scenario(
  "Systems: list, share, archive and delete",
  async ({ actor, phase }) => {
    const creator = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);

    await phase("List own systems");
    const { systemId, revision } = await draftOf(creator, emberTrailDocument);
    const system = `/systems/${systemId}` as const;
    const { versionId } = await publish(creator, systemId, revision);
    const later = await createBlank(creator, "Second system");
    const firstPage = await creator.json<Page>("GET /systems?limit=1");
    expect(firstPage.systems.map((entry) => entry.systemId)).toEqual([later.system.systemId]);
    const secondPage = await creator.json<Page>(`GET /systems?limit=1&cursor=${firstPage.nextCursor}`);
    expect(secondPage.systems[0]).toMatchObject({
      systemId,
      name: "Ember Trail",
      access: "private",
      lifecycle: "active",
    });

    await phase("Share the rules");
    const tables = `/system-versions/${versionId}/reference-data` as const;
    const datasets = await creator.json<{ datasets: Array<{ datasetId: string; records: number }> }>(
      `GET ${tables}`,
    );
    expect(datasets.datasets.map(({ datasetId, records }) => [datasetId, records])).toEqual([
      ["paths", 2],
      ["bestiary", 2],
      ["lore", 2],
    ]);
    await stranger.status(`GET ${tables}`, 404);
    for (const access of ["link", "public"] as const) {
      expect(await creator.json(`PUT ${system}/sharing`, { access })).toEqual({ systemId, access });
      expect(await stranger.json(`GET ${tables}`)).toEqual(datasets);
      // Use does not open the draft, and nobody else's systems are listed.
      await stranger.status(`GET ${system}`, 404);
      expect((await stranger.json<Page>("GET /systems")).systems).toEqual([]);
    }
    expect(
      (
        await stranger.json<{ dataset: { records: Array<{ id: string }> } }>(`GET ${tables}/bestiary`)
      ).dataset.records.map((record) => record.id),
    ).toEqual(["ash_wolf", "cinder_boar"]);
    await stranger.status(`GET ${tables}/unknown_table`, 404);
    await stranger.status(`PUT ${system}/sharing`, 404, { access: "private" });
    await stranger.status(`PATCH ${system}`, 404, { lifecycle: "archived" });
    await stranger.status(`DELETE ${system}`, 404);

    await phase("Archive and recover");
    await creator.status(`PATCH ${system}`, 400, {});
    expect(await creator.json(`PATCH ${system}`, { lifecycle: "archived" })).toEqual({
      systemId,
      lifecycle: "archived",
      access: null,
    });
    // Repeating it is harmless.
    expect(await creator.json(`PATCH ${system}`, { lifecycle: "archived" })).toMatchObject({
      lifecycle: "archived",
    });
    await stranger.status(`GET ${tables}`, 404);
    expect(await creator.json(`PATCH ${system}`, { lifecycle: "active", access: "link" })).toEqual({
      systemId,
      lifecycle: "active",
      access: "link",
    });
    await stranger.status(`GET ${tables}`, 200);
    await creator.json(`PUT ${system}/sharing`, { access: "private" });
    await stranger.status(`GET ${tables}`, 404);

    await phase("Delete");
    const extension = await creator.command<{ extension: { extensionId: string } }>(
      `POST ${system}/extensions`,
      { baseVersionId: versionId, name: "Pack" },
      201,
    );
    await creator.status(`DELETE ${system}`, 409);
    await creator.json(`DELETE /systems/${extension.extension.extensionId}`);
    expect(await creator.json(`DELETE ${system}`)).toEqual({ systemId });
    await creator.status(`DELETE ${system}`, 404);
    await creator.status(`GET ${system}`, 404);
    await creator.status(`GET ${tables}`, 404);
    expect((await creator.json<Page>("GET /systems")).systems.map((entry) => entry.systemId)).toEqual([
      later.system.systemId,
    ]);
  },
  { usesFixture: false },
);

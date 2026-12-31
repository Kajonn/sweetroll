import { randomUUID } from "node:crypto";
import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { expect } from "vitest";
import { emberTrailDocument } from "./fixtures/ember-trail/document.ts";
import { type ScenarioActor, scenario } from "./runner.ts";

/**
 * Writing an extension through public API v1: drafts checked against a base
 * version, preview, publishing, sharing, template art and deletion. Playing
 * with an extension is in `extensions.test.ts`.
 */
type Finding = { code: string; path: string; message: string };
type ExtensionVersion = {
  versionId: string;
  semanticVersion: string;
  lifecycle: string;
  builtAgainstVersionId: string;
  releaseNotes: string;
};
type Workspace = {
  extension: {
    extensionId: string;
    baseSystemId: string;
    name: string;
    access: string;
    lifecycle: string;
    owned: boolean;
  };
  draft: {
    revision: number;
    document: { templates: Array<{ id: string; image?: Image }> };
    baseVersionId: string;
  };
  versions: ExtensionVersion[];
  assessment: { ok: boolean; diagnostics: Finding[]; warnings: Finding[] };
};
type Image = { fileId: string; description: string; contentType: string; width: number; height: number };
type Page = {
  extensions: Array<Workspace["extension"] & { latestVersion: ExtensionVersion | null }>;
  nextCursor: string | null;
};

const creatorScopes = ["systems:read", "systems:write"] as const;

const trinket = (id: string, label: string) => ({ kind: "item", id, label, fields: [], grantedActions: [] });

/** An original pack for Ember Trail: a lantern whose glow adds the hero's Might, and a trinket. */
function lanternPack({ source = "dice(1, 6) + fields.might", trinkets = ["charm"] } = {}) {
  return {
    schemaVersion: "2.0",
    metadata: { name: "Lantern pack", description: "Light for the trail.", language: "en" },
    expressions: [{ id: "glow_roll", context: "roll", resultType: "number", source, fallback: 0 }],
    templates: [
      {
        kind: "item",
        id: "lantern",
        label: "Lantern",
        fields: [],
        grantedActions: [
          {
            kind: "roll",
            id: "glow",
            label: "Glow",
            expressionId: "glow_roll",
            inputs: [],
            outputTemplate: "Glow: {total}",
          },
        ],
      },
      ...trinkets.map((id) => trinket(id, id)),
    ],
  };
}

async function publishSystem(
  creator: ScenarioActor,
  document: SystemDocumentV1,
): Promise<{ systemId: string; versionId: string; revision: number }> {
  const created = await creator.command<{ system: { systemId: string } }>(
    "POST /systems",
    { name: document.metadata.name },
    201,
  );
  const { systemId } = created.system;
  const saved = await creator.json<{ draft: { revision: number } }>(`PUT /systems/${systemId}/draft`, {
    document,
    expectedRevision: 1,
  });
  const { versionId } = await creator.command<{ versionId: string }>(
    `POST /systems/${systemId}/publish`,
    {
      expectedRevision: saved.draft.revision,
      semanticVersion: "1.0.0",
    },
    201,
  );
  return { systemId, versionId, revision: saved.draft.revision };
}

scenario(
  "Extension authoring: draft, preview and publish against a base version",
  async ({ actor, phase }) => {
    const author = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);

    await phase("Create an extension");
    const base = await publishSystem(author, emberTrailDocument);
    // A version everyone may use, but of another system.
    const {
      templates: [other],
    } = await author.json<{ templates: Array<{ versionId: string }> }>("GET /templates");
    const list = `/systems/${base.systemId}/extensions` as const;
    const create = { baseVersionId: base.versionId, name: "Lantern pack", idempotencyKey: randomUUID() };
    const opened = await author.json<Workspace>(`POST ${list}`, create, 201);
    expect(opened).toMatchObject({
      extension: {
        baseSystemId: base.systemId,
        name: "Lantern pack",
        access: "private",
        lifecycle: "active",
        owned: true,
      },
      draft: { revision: 1, baseVersionId: base.versionId, document: { templates: [] } },
      versions: [],
      assessment: { ok: true },
    });
    const { extensionId } = opened.extension;
    const extension = `/extensions/${extensionId}` as const;
    expect((await author.json<Workspace>(`POST ${list}`, create, 201)).extension.extensionId).toBe(
      extensionId,
    );
    await author.status(`POST ${list}`, 409, { ...create, name: "Another pack" });
    // The base must be a version of this system that the author may use.
    await author.status(`POST ${list}`, 404, {
      ...create,
      baseVersionId: other!.versionId,
      idempotencyKey: randomUUID(),
    });
    await stranger.status(`POST ${list}`, 404, { ...create, idempotencyKey: randomUUID() });

    await phase("Save and check the draft");
    const broken = await author.json<Workspace>(`PUT ${extension}/draft`, {
      expectedRevision: 1,
      document: lanternPack({ source: "dice(1, 6) + fields.luck" }),
    });
    expect(broken.draft.revision).toBe(2);
    expect(broken.assessment.ok).toBe(false);
    expect(broken.assessment.diagnostics[0]!.path).toMatch(/^\/expressions\//);
    await author.status(`POST ${extension}/preview`, 422);
    await author.status(`POST ${extension}/publish`, 422, {
      expectedRevision: 2,
      semanticVersion: "1.0.0",
      idempotencyKey: randomUUID(),
    });
    await author.status(`PUT ${extension}/draft`, 409, { expectedRevision: 1, document: lanternPack() });
    await author.status(`PUT ${extension}/draft`, 422, {
      expectedRevision: 2,
      document: { templates: "none" },
    });
    await author.status(`PUT ${extension}/draft`, 400, {
      expectedRevision: 2,
      document: lanternPack(),
      baseVersionId: other!.versionId,
    });
    const fixed = await author.json<Workspace>(`PUT ${extension}/draft`, {
      expectedRevision: 2,
      document: lanternPack(),
    });
    expect(fixed).toMatchObject({
      draft: { revision: 3, document: lanternPack() },
      assessment: { ok: true, diagnostics: [] },
    });

    await phase("Preview and publish");
    const preview = await author.json<{
      baseVersionId: string;
      package: { templates: Array<{ id: string }> };
    }>(`POST ${extension}/preview`);
    expect(preview.baseVersionId).toBe(base.versionId);
    expect(preview.package.templates.map((template) => template.id)).toEqual(["lantern", "charm"]);
    const first = {
      expectedRevision: 3,
      semanticVersion: "1.0.0",
      releaseNotes: "First light",
      idempotencyKey: randomUUID(),
    };
    const v1 = await author.json<ExtensionVersion>(`POST ${extension}/publish`, first, 201);
    expect(v1).toMatchObject({
      semanticVersion: "1.0.0",
      releaseNotes: "First light",
      lifecycle: "published",
      builtAgainstVersionId: base.versionId,
    });
    expect((await author.json<ExtensionVersion>(`POST ${extension}/publish`, first, 201)).versionId).toBe(
      v1.versionId,
    );

    await phase("Remove an item: a breaking change");
    const smaller = await author.json<Workspace>(`PUT ${extension}/draft`, {
      expectedRevision: 3,
      document: lanternPack({ trinkets: [] }),
    });
    const next = { expectedRevision: smaller.draft.revision };
    const breaking = await author.refused(`POST ${extension}/publish`, 422, {
      ...next,
      semanticVersion: "2.0.0",
      idempotencyKey: randomUUID(),
    });
    expect(breaking.diagnostics).toContainEqual(expect.objectContaining({ code: "template_removed" }));
    const v2 = await author.command<ExtensionVersion>(
      `POST ${extension}/publish`,
      { ...next, semanticVersion: "2.0.0", acknowledgeBreaking: true },
      201,
    );
    expect(
      (await author.json<Workspace>(`GET ${extension}`)).versions.map((version) => version.versionId),
    ).toEqual([v2.versionId, v1.versionId]);
  },
  { usesFixture: false },
);

scenario(
  "Extension authoring: move to a newer base, share, archive and delete",
  async ({ actor, phase, png }) => {
    const author = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);

    await phase("Move the draft to a newer base version");
    const base = await publishSystem(author, emberTrailDocument);
    const system = `/systems/${base.systemId}` as const;
    const {
      extension: { extensionId },
    } = await author.command<Workspace>(
      `POST ${system}/extensions`,
      { baseVersionId: base.versionId, name: "Lantern pack" },
      201,
    );
    const extension = `/extensions/${extensionId}` as const;
    const newer = await author.command<{ versionId: string }>(
      `POST ${system}/publish`,
      { expectedRevision: base.revision, semanticVersion: "1.1.0" },
      201,
    );
    const moved = await author.json<Workspace>(`PUT ${extension}/draft`, {
      expectedRevision: 1,
      document: lanternPack(),
      baseVersionId: newer.versionId,
    });
    expect(moved).toMatchObject({ draft: { baseVersionId: newer.versionId }, assessment: { ok: true } });

    await phase("Template art");
    // An extension's art, sharing, archiving and deletion use the system routes with its ID.
    const art = `/systems/${extensionId}/templates/lantern/image` as const;
    const placed = await author.command<{ revision: number; image: Image }>(`PUT ${art}`, {
      description: "A lit lantern",
      contentType: "image/png",
      dataBase64: await png("#d9a441"),
      expectedRevision: moved.draft.revision,
    });
    expect(placed).toMatchObject({
      revision: moved.draft.revision + 1,
      image: { description: "A lit lantern", width: 48, height: 32 },
    });
    expect((await author.json<Workspace>(`GET ${extension}`)).draft.document.templates[0]!.image).toEqual(
      placed.image,
    );
    const version = await author.command<ExtensionVersion>(
      `POST ${extension}/publish`,
      { expectedRevision: placed.revision, semanticVersion: "1.0.0" },
      201,
    );
    expect(version.builtAgainstVersionId).toBe(newer.versionId);

    await phase("Share");
    const published =
      `/system-versions/${version.versionId}/templates/lantern/image/${placed.image.fileId}` as const;
    await stranger.status(`GET ${system}/extensions`, 404);
    await author.json(`PUT ${system}/sharing`, { access: "link" });
    await author.json(`PUT /systems/${extensionId}/sharing`, { access: "link" });
    // A link extension is usable from its version ID and listed only for its owner.
    expect((await stranger.json<Page>(`GET ${system}/extensions`)).extensions).toEqual([]);
    expect((await stranger.download(`GET ${published}`)).contentType).toContain("image/png");
    expect((await author.json<Page>(`GET ${system}/extensions`)).extensions).toMatchObject([
      { extensionId, owned: true, latestVersion: { versionId: version.versionId } },
    ]);
    await author.json(`PUT /systems/${extensionId}/sharing`, { access: "public" });
    expect((await stranger.json<Page>(`GET ${system}/extensions`)).extensions).toMatchObject([
      { extensionId, owned: false, latestVersion: { versionId: version.versionId } },
    ]);
    await stranger.status(`GET ${extension}`, 404);
    await stranger.status(`PUT ${extension}/draft`, 404, {
      expectedRevision: placed.revision,
      document: lanternPack(),
    });
    // An extension is not a system: it is not in the library and has no system draft.
    expect(
      (await author.json<{ systems: Array<{ systemId: string }> }>("GET /systems")).systems.map(
        (entry) => entry.systemId,
      ),
    ).toEqual([base.systemId]);
    await author.status(`GET /systems/${extensionId}`, 404);

    await phase("Others may extend a shared system");
    const theirs = await stranger.command<Workspace>(
      `POST ${system}/extensions`,
      { baseVersionId: newer.versionId, name: "Their pack" },
      201,
    );
    expect(theirs.extension.owned).toBe(true);
    expect(
      (await author.json<Page>(`GET ${system}/extensions`)).extensions.map((entry) => entry.extensionId),
    ).toEqual([extensionId]);

    await phase("Archive and delete");
    await author.json(`PATCH /systems/${extensionId}`, { lifecycle: "archived" });
    await author.status(`POST ${extension}/publish`, 409, {
      expectedRevision: placed.revision,
      semanticVersion: "1.1.0",
      idempotencyKey: randomUUID(),
    });
    expect(
      (await stranger.json<Page>(`GET ${system}/extensions`)).extensions.map((entry) => entry.extensionId),
    ).toEqual([theirs.extension.extensionId]);
    await stranger.status(`GET ${published}`, 404);
    await author.status(`DELETE ${system}`, 409);
    expect(await author.json(`DELETE /systems/${extensionId}`)).toEqual({ systemId: extensionId });
    await author.status(`GET ${extension}`, 404);
  },
  { usesFixture: false },
);

import { randomUUID } from "node:crypto";

import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ErrorReporter } from "../../src/platform/error-reporting.js";
import { d6SuccessPoolDocument } from "../../src/systems/implementation/package/fixtures/index.js";
import type { SystemDocumentV1 } from "../../src/systems/implementation/package/schema/document.js";
import { sharedPackageCache } from "../../src/systems/implementation/runtime/package-cache.js";
import { buildI3App, createI3Pool, createI3Schema, dropI3Schema, type I3AppHandle } from "./i3-app.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl === undefined ? describe.skip : describe;

// Review of PR #108: `apply` returned the entry command's promise without
// awaiting it inside its try, so a package-load failure rethrown during an
// entry write skipped the module's reporter and answered 500 internal.
describeWithDatabase("character entry writes when the published package cannot be loaded", () => {
  const schema = `entry_load_${randomUUID().replaceAll("-", "")}`;
  const reportError = vi.fn<ErrorReporter>();
  let pool: Pool;
  let app: I3AppHandle;
  let failPackageQueries = false;
  let characterId: string;
  let entryId: string;
  let revision: number;

  const headers = () => ({ cookie: app.users.ada.cookie });

  beforeAll(async () => {
    await createI3Schema(databaseUrl!, schema);
    pool = createI3Pool(databaseUrl!, schema);
    // Fail only the published-package query, as a statement timeout would.
    const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
    (pool as unknown as { query: (...args: unknown[]) => Promise<unknown> }).query = (...args) => {
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: unknown } | undefined)?.text;
      if (failPackageQueries && typeof text === "string" && text.includes("SELECT package_json, checksum")) {
        return Promise.reject(Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }));
      }
      return query(...args);
    };
    app = await buildI3App({ pool, reportError });

    const document: SystemDocumentV1 = structuredClone(d6SuccessPoolDocument);
    document.slots = [{ id: "gear", label: "Gear", accepts: ["item"] }];
    document.templates = [{ id: "rope", label: "Rope", kind: "item", fields: [], grantedActions: [{
      kind: "roll", id: "rope_pool", label: "Rope Pool", expressionId: "rope_pool_expr",
      inputs: [{ id: "rope_dice", label: "Rope Dice", valueType: "integer", required: false, default: 0 }], outputTemplate: "Successes: {total}",
    }] }];
    document.expressions.push({ id: "rope_pool_expr", context: "roll", resultType: "number", fallback: 0, source: "countSuccesses(dice(fields.attribute + fields.skill + inputs.rope_dice, 6), 6)" });
    document.sheets[0]!.sections[1]!.elements.push({ kind: "slot", id: "gear_element", slotId: "gear" });
    const created = await app.app.inject({
      method: "POST", url: "/systems", headers: headers(),
      payload: { source: { kind: "blank", name: "Entry load failures" }, idempotencyKey: randomUUID() },
    });
    expect(created.statusCode, created.body).toBe(201);
    const systemId = created.json().workspace.system.systemId as string;
    const saved = await app.app.inject({
      method: "PUT", url: `/systems/${systemId}/draft`, headers: headers(),
      payload: { expectedRevision: created.json().workspace.draft.revision, document },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const published = await app.app.inject({
      method: "POST", url: `/systems/${systemId}/publish`, headers: headers(),
      payload: {
        expectedRevision: saved.json().workspace.draft.revision, semanticVersion: "1.0.0", releaseNotes: "",
        idempotencyKey: randomUUID(), acknowledgeBreaking: true,
      },
    });
    expect(published.statusCode, published.body).toBe(200);
    const character = await app.app.inject({
      method: "POST", url: "/characters", headers: headers(),
      payload: {
        systemVersionId: published.json().version.versionId, entityDefinitionId: "character", name: "Roper",
        idempotencyKey: randomUUID(),
      },
    });
    expect(character.statusCode, character.body).toBe(201);
    characterId = character.json().character.characterId as string;
    entryId = randomUUID();
    const added = await app.app.inject({
      method: "POST", url: `/characters/${characterId}/entries`, headers: headers(),
      payload: { entry: { entryId, slotId: "gear", templateId: "rope", values: {}, quantity: 1 }, expectedRevision: 1, idempotencyKey: randomUUID() },
    });
    expect(added.statusCode, added.body).toBe(200);
    revision = added.json().result.character.revision as number;
  });

  afterAll(async () => {
    failPackageQueries = false;
    await app?.app.close();
    await pool?.end();
    await dropI3Schema(databaseUrl!, schema);
  });

  it.each([
    ["POST", () => `/characters/${characterId}/entries`,
      () => ({ entry: { entryId: randomUUID(), slotId: "gear", templateId: "rope", values: {}, quantity: 1 } })],
    ["PATCH", () => `/characters/${characterId}/entries/${entryId}`, () => ({ values: {}, quantity: 2 })],
    ["DELETE", () => `/characters/${characterId}/entries/${entryId}`, () => ({})],
  ] as const)("%s answers 503 and reports the failure with its request ID", async (method, url, body) => {
    reportError.mockClear();
    sharedPackageCache.clear();
    failPackageQueries = true;
    try {
      const response = await app.app.inject({
        method, url: url(), headers: headers(),
        payload: { ...body(), expectedRevision: revision, idempotencyKey: randomUUID() },
      });
      expect(response.statusCode, response.body).toBe(503);
      const result = response.json() as { requestId: string; error: { code: string } };
      expect(result.error.code).toBe("temporarily_unavailable");
      expect(reportError).toHaveBeenCalledWith(
        expect.objectContaining({ code: "57014" }),
        { operation: "characters.apply", requestId: result.requestId },
      );
    } finally {
      failPackageQueries = false;
    }
  });
});

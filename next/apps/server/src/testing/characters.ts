import type { CharacterMutation, CharacterSheet } from "@sweetroll/contracts";
import { d20Document } from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1 } from "@sweetroll/rules/package";
import type pg from "pg";
import { key, type TestClient } from "./api.ts";
import { compiledPackage, insertSystem, insertVersion } from "./systems.ts";

// Published rules and characters for tests that are about something else.

export type Failure = {
  error: { code: string; message: string; details?: { latestRevision?: number } & Record<string, unknown> };
};

/** Publishes a system that anyone may use, in the name of `owner`. */
export async function publishRules(
  pool: pg.Pool,
  owner: TestClient,
  document: SystemDocumentV1 = d20Document,
  access = "public",
): Promise<{ systemId: string; versionId: string }> {
  const systemId = await insertSystem(pool, { ownerId: owner.userId, access });
  return { systemId, versionId: await insertVersion(pool, systemId, compiledPackage(systemId, document)) };
}

export type TestCharacter = {
  readonly characterId: string;
  readonly path: string;
  /** The answer of a call below the character's own path, which has to succeed. */
  get<T>(path: string): Promise<T>;
  sheet(): Promise<CharacterSheet>;
  /** Sends a command at the character's revision as it is now, unless `body` names one. */
  send<T = CharacterMutation>(
    method: string,
    path: string,
    body?: object,
    client?: TestClient,
  ): Promise<{ status: number; body: T & Failure; headers: Record<string, unknown> }>;
};

export async function createTestCharacter(
  client: TestClient,
  versionId: string,
  more: object = {},
): Promise<TestCharacter> {
  const created = await client.call<CharacterMutation>("POST", "/characters", {
    name: "Aria",
    systemVersionId: versionId,
    entityDefinitionId: "character",
    ...key(),
    ...more,
  });
  if (created.status !== 201) throw new Error(`create failed: ${JSON.stringify(created.body)}`);
  return testCharacter(client, created.body.characterId);
}

export function testCharacter(client: TestClient, characterId: string): TestCharacter {
  const path = `/characters/${characterId}`;
  async function get<T>(below: string): Promise<T> {
    const { status, body } = await client.call<T>("GET", path + below);
    if (status !== 200) throw new Error(`GET ${path}${below} answered ${status}: ${JSON.stringify(body)}`);
    return body;
  }
  const sheet = () => get<CharacterSheet>("");
  return {
    characterId,
    path,
    get,
    sheet,
    async send(method, below, body = {}, as = client) {
      const expectedRevision = "expectedRevision" in body ? undefined : (await sheet()).revision;
      return as.call(method, path + below, {
        ...(expectedRevision !== undefined && { expectedRevision }),
        ...key(),
        ...body,
      });
    },
  };
}

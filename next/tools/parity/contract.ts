import { readFileSync } from "node:fs";
import { join } from "node:path";

import { openApiDocument } from "@sweetroll/contracts/openapi";

import { differences } from "./publish.ts";
import { REPOSITORY, SOURCES, shape } from "./sources.ts";

// Compares the rewrite's API contract with the current app's published one,
// operation by operation: parameters, request body, success status and
// response. Descriptions, examples and the order of a schema's keywords do
// not matter.

type Json = Record<string, unknown>;
type Document = {
  paths: Record<string, Record<string, Json>>;
  components: { schemas: Record<string, unknown> };
};

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Intended differences, each with the decision that takes it. */
export const INTENDED: readonly { operations: RegExp; path: RegExp; decision: string; why: string }[] = [
  {
    operations: /^previewSystemDraft$/,
    path: /^\/response\/(properties|required)\/(snapshotId|expiresAt)$/,
    decision: "W23",
    why: "A preview is returned and not stored",
  },
  {
    operations: /^saveSystemDraft$/,
    path: /^\/body\/properties\/idempotencyKey$/,
    decision: "W22",
    why: "A draft save accepts a key",
  },
  {
    operations: /^getCharacterCreationOptions$/,
    path: /^\/response\/(properties|required)\/(systemId|systemName|semanticVersion)$/,
    decision: "W44",
    why: "What a character can be made with names its rules",
  },
  {
    operations: /^listCharacterCreationVersions$/,
    path: /^\/parameters\/query latest$/,
    decision: "W44",
    why: "Each system can be listed once",
  },
  {
    operations: /Roll|Action|Activity/,
    path: /\/rollId(\/|$)/,
    decision: "W26",
    why: "Every roll has an ID",
  },
  {
    operations: /Roll|Action|Activity/,
    path: /\/schemaVersion$/,
    decision: "W14",
    why: "A roll carries the version of its document",
  },
  {
    operations: /^manageCharacter$/,
    path: /^\/response\/properties\/(roll|nominal)\//,
    decision: "W25",
    why: "Managing a character answers no roll, and the contract says so",
  },
  {
    operations: /^exportCharacter$/,
    path: /^\/response\/properties\/extensions$/,
    decision: "W25",
    why: "The contract names the extensions that both apps export",
  },
  {
    operations: /^(create|update)CampaignContent$/,
    path: /^\/body\/properties\/tags\//,
    decision: "W27",
    why: "The contract has the limits on tags that both apps keep",
  },
  {
    operations: /Scene/,
    path: /^\/response\/((properties\/scenes\/items\/)?(properties|required))\/name$/,
    decision: "W50",
    why: "A scene has the name of its picture",
  },
  {
    operations: /^exportCampaign$/,
    path: /\/bindings\//,
    decision: "W27",
    why: "The contract says what a binding of a roll is",
  },
  {
    operations: /^listCampaignCharacters$/,
    path: /\/(properties|required)\/(broughtBy|offeredTo|portraitFileId)$/,
    decision: "W49",
    why: "The characters of a campaign come with who gets them",
  },
  {
    operations: /^listCampaignActivity$/,
    path: /\/sourceRollId\//,
    decision: "W26",
    why: "The ID of a roll is a UUID",
  },
  {
    operations: /^listCharacterEntryTemplates$/,
    path: /^\/response\/properties\/templates\/items\/properties\/id\//,
    decision: "W27",
    why: "A campaign's template is listed by its UUID, and the contract says so",
  },
  {
    operations: /^(createScene|replaceSceneBackground|editSceneFog|(place|move|remove)SceneToken)$/,
    path: /^\/response\/(properties|required)\/fog$/,
    decision: "W33",
    why: "A command on a scene answers without the fog",
  },
  {
    operations: /^listCampaigns$/,
    path: /\/(properties|required)\/(role|ownerName|systemName|characters)$/,
    decision: "W49",
    why: "The list of campaigns says what the reader is in each",
  },
  {
    operations: /^listCampaignActivity$/,
    path: /\/(properties|required)\/(actorName|noteTitle|roll|character|action)$/,
    decision: "W49",
    why: "The activity of a campaign names what it is about",
  },
  {
    operations: /^reviewInvitation$/,
    path: /^\/response\/(properties|required)\/systemName$/,
    decision: "W49",
    why: "An invitation names the system",
  },
];

const IGNORED = new Set(["description", "example", "examples", "title", "$id"]);

/** A response object that says it has no other properties promises no less than one that does not say. */
function unclosed(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(unclosed);
  if (!isObject(schema)) return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key, value]) => key !== "additionalProperties" || value !== false)
      .map(([key, value]) => [key, unclosed(value)]),
  );
}

/** One schema with its references followed and written in one way. */
function plain(schema: unknown, schemas: Json, open: readonly string[] = []): unknown {
  if (Array.isArray(schema)) return schema.map((item) => plain(item, schemas, open));
  if (!isObject(schema)) return schema;
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.replace(/^#\/components\/schemas\//, "");
    // The two documents may name a recursive schema differently.
    if (open.includes(name)) return { recursive: open.length - open.indexOf(name) };
    return plain(schemas[name], schemas, [...open, name]);
  }
  const words = Array.isArray(schema.anyOf) ? schema.anyOf.map((item) => isObject(item) && item.const) : [];
  if (words.length > 0 && words.every((word) => typeof word === "string")) return { enum: words.sort() };
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !IGNORED.has(key))
      .map(([key, value]) => {
        if (key === "properties" && isObject(value)) {
          return [
            key,
            Object.fromEntries(
              Object.entries(value).map(([name, inner]) => [name, plain(inner, schemas, open)]),
            ),
          ];
        }
        if (key === "required" && Array.isArray(value)) {
          return [key, Object.fromEntries(value.map((name) => [name, true]))];
        }
        return [key, plain(value, schemas, open)];
      }),
  );
}

function operationShape(operation: Json, schemas: Json): Json {
  const content = (value: unknown) => (isObject(value) && isObject(value.content) ? value.content : {});
  const schemaOf = (value: unknown) => {
    const types = content(value);
    const json = types["application/json"];
    if (isObject(json)) return plain(json.schema, schemas);
    return Object.keys(types).sort();
  };
  const parameters = (operation.parameters as Json[] | undefined) ?? [];
  const [status, success] = Object.entries(operation.responses as Json).find(([code]) =>
    code.startsWith("2"),
  ) as [string, unknown];
  return {
    parameters: Object.fromEntries(
      parameters.map((parameter) => [
        `${parameter.in} ${parameter.name}`,
        { required: parameter.required, schema: plain(parameter.schema, schemas) },
      ]),
    ),
    body: operation.requestBody === undefined ? null : schemaOf(operation.requestBody),
    status,
    response: unclosed(schemaOf(success)),
  };
}

function operations(document: Document) {
  return new Map(
    Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, operation]) => [
        `${method.toUpperCase()} ${shape(path)}`,
        operation,
      ]),
    ),
  );
}

export type Comparison = { compared: string[]; unexplained: string[]; unused: string[] };

/** Every operation both documents have. An operation only one has is the parity inventory's business. */
export function compareContracts(current: Document, next: Document): Comparison {
  const used = new Set<object>();
  const compared: string[] = [];
  const unexplained: string[] = [];
  const nextOperations = operations(next);
  for (const [route, operation] of operations(current)) {
    const counterpart = nextOperations.get(route);
    if (counterpart === undefined || route === "GET /openapi.json") continue;
    const id = String(counterpart.operationId);
    compared.push(id);
    const found = differences(
      operationShape(operation, current.components.schemas),
      operationShape(counterpart, next.components.schemas),
    );
    for (const line of found) {
      const path = line.slice(0, line.indexOf(":"));
      const intended = INTENDED.find((entry) => entry.operations.test(id) && entry.path.test(path));
      if (intended === undefined) unexplained.push(`${id} ${line}`);
      else used.add(intended);
    }
  }
  return {
    compared,
    unexplained,
    unused: INTENDED.filter((entry) => !used.has(entry)).map((entry) => `${entry.decision}: ${entry.why}`),
  };
}

export const currentContract = (): Document =>
  JSON.parse(readFileSync(join(REPOSITORY, SOURCES.publicApi), "utf8")) as Document;

export const nextContract = (): Document => openApiDocument() as unknown as Document;

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { decodeSystemExport, type SystemDocumentV1, type SystemExportV1 } from "@sweetroll/rules/package";

import { advancedD20Document } from "../../packages/rules/src/package/fixtures/advanced-d20.ts";
import { derivedTemplateDocument } from "../../packages/rules/src/package/fixtures/campaign-derived.ts";
import { emberRoadDocument } from "../../packages/rules/src/package/fixtures/card-decks.ts";
import {
  customDiceDocument,
  customDiceFixtures,
} from "../../packages/rules/src/package/fixtures/custom-dice.ts";
import {
  dynamicPoolDocument,
  dynamicPoolFixtures,
} from "../../packages/rules/src/package/fixtures/dynamic-pools.ts";
import {
  d6SuccessPoolDocument,
  d20Document,
  pbta2d6Document,
} from "../../packages/rules/src/package/fixtures/index.ts";
import { namedDicePoolDocument } from "../../packages/rules/src/package/fixtures/named-dice-pool.ts";
import { bridgeContestDocument } from "../../packages/rules/src/package/fixtures/opposed.ts";
import {
  gradedPercentileDocument,
  gradedPushDocument,
  movesDocument,
} from "../../packages/rules/src/package/fixtures/outcome-systems.ts";
import { REPOSITORY } from "./sources.ts";

/**
 * What a case must do on the reference app: `publishes`, `invalid` (saved with
 * findings, never published) or `refused` (not even saved).
 */
export type Expectation = "publishes" | "invalid" | "refused";

export type PublishCase = { name: string; expect: Expectation } & (
  | { document: unknown }
  | { exported: unknown }
);

const EXAMPLES = "docs/contracts/examples";

const example = (file: string): unknown => JSON.parse(readFileSync(join(REPOSITORY, EXAMPLES, file), "utf8"));

/** The original test systems live in the current app's tests, outside this project's type checks. */
async function currentAppDocument(file: string, name: string): Promise<unknown> {
  const module = (await import(join(REPOSITORY, "tests/integration/fixtures", file))) as Record<
    string,
    unknown
  >;
  const document = module[name];
  if (document === undefined) throw new Error(`${file} does not export ${name}`);
  return document;
}

/** The d20 rules with one kind of mistake each. */
const MISTAKES: Record<string, { expect: Expectation; make(document: SystemDocumentV1): void }> = {
  "a formula reads an unknown field": {
    expect: "invalid",
    make: (document) => setFormula(document, "10 + fields.agility"),
  },
  "a formula does not parse": {
    expect: "invalid",
    make: (document) => setFormula(document, "10 + (fields.modifier"),
  },
  "a formula has the wrong type": {
    expect: "invalid",
    make: (document) => setFormula(document, "fields.modifier > 2"),
  },
  "a formula reads itself": {
    expect: "invalid",
    make: (document) => setFormula(document, "fields.defense + 1"),
  },
  "a field ID is used twice": {
    expect: "refused",
    make: ({ entities }) => entities[0]?.fields.push(structuredClone(first(entities[0].fields))),
  },
  "a sheet belongs to an unknown entity": {
    expect: "refused",
    make: ({ sheets }) => Object.assign(first(sheets), { targetEntityId: "nobody" }),
  },
  "a sheet shows an unknown field": {
    expect: "refused",
    make: ({ sheets }) =>
      first(first(sheets).sections).elements.push({ kind: "field", id: "lost", fieldId: "lost" }),
  },
  "an action uses an unknown formula": {
    expect: "refused",
    make: ({ actions }) => Object.assign(first(actions), { expressionId: "lost" }),
  },
  "every formula reads an unknown field": {
    expect: "invalid",
    make: ({ expressions }) => {
      for (const expression of expressions) expression.source = "fields.agility";
    },
  },
  "an unknown property": {
    expect: "refused",
    make: (document) => Object.assign(document, { scripts: [] }),
  },
  "a missing list": {
    expect: "refused",
    make: (document) => Reflect.deleteProperty(document, "entities"),
  },
  "an unknown schema version": {
    expect: "refused",
    make: (document) => Object.assign(document, { schemaVersion: "9.0" }),
  },
};

function first<T>(list: readonly T[] | undefined): T {
  const item = list?.[0];
  if (item === undefined) throw new Error("The d20 fixture no longer has what a mistake changes");
  return item;
}

function setFormula(document: SystemDocumentV1, source: string): void {
  first(document.expressions.filter((expression) => expression.id === "defense_expr")).source = source;
}

function changed(make: (document: SystemDocumentV1) => void): SystemDocumentV1 {
  const document = structuredClone(d20Document);
  make(document);
  return document;
}

function exampleExport(file: string): SystemExportV1 {
  const decoded = decodeSystemExport(JSON.stringify(example(file)));
  if (!decoded.ok) throw new Error(`${file} is not a valid export`);
  return decoded.value;
}

/** Every system document and export the repository holds as a fixture, and documents that must fail. */
export async function publishCases(): Promise<PublishCase[]> {
  const documents: Record<string, unknown> = {
    d20: d20Document,
    "d6 success pool": d6SuccessPoolDocument,
    "PbtA 2d6": pbta2d6Document,
    "advanced d20": advancedD20Document(),
    "campaign-derived values": derivedTemplateDocument(),
    "card decks": emberRoadDocument,
    "named dice pool": namedDicePoolDocument(),
    "opposed rolls": bridgeContestDocument,
    moves: movesDocument(),
    "graded percentile": gradedPercentileDocument(),
    "graded push": gradedPushDocument(),
    ...Object.fromEntries(
      customDiceFixtures.map((fixture) => [`custom dice: ${fixture.id}`, customDiceDocument(fixture)]),
    ),
    ...Object.fromEntries(
      dynamicPoolFixtures.map((fixture) => [`dynamic pool: ${fixture.id}`, dynamicPoolDocument(fixture)]),
    ),
    "Ember Trail": await currentAppDocument("ember-trail/document.ts", "emberTrailDocument"),
    Knave: await currentAppDocument("knave.ts", "knaveDocument"),
    "contract example": example("d20-system-document-v1.json"),
    // Neither app compares a default with its field's range.
    "default outside its range": changed(({ entities }) =>
      Object.assign(first(entities[0]?.fields), { default: 99 }),
    ),
  };
  const altered = structuredClone(exampleExport("d20-system-export-v1.json"));
  altered.package.name = "Changed after export";
  return [
    ...Object.entries(documents).map(([name, document]) => ({
      name,
      expect: "publishes" as const,
      document,
    })),
    ...["d20", "pbta2d6", "yzCountedSuccess"].map((name) => ({
      name: `import ${name}`,
      expect: "publishes" as const,
      exported: exampleExport(`${name}-system-export-v1.json`),
    })),
    ...Object.entries(MISTAKES).map(([name, mistake]) => ({
      name: `mistake: ${name}`,
      expect: mistake.expect,
      document: changed(mistake.make),
    })),
    { name: "import an altered export", expect: "refused" as const, exported: altered },
  ];
}

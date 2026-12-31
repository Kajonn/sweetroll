/**
 * Writes `spec/parity-inventory.md`: every operation of the current app's
 * server and every browser test file, with the design section it implements
 * and the test that proves the rewrite keeps it.
 *
 *   node tools/parity/inventory.ts           # write the inventory
 *   node tools/parity/inventory.ts --check   # fail if it is out of date or incomplete
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { nextContract } from "./contract.ts";
import { readCoverage } from "./coverage.ts";
import {
  API_AREAS,
  BROWSER_TESTS,
  PROVED_IN_REWRITE,
  FINDINGS,
  JOURNEYS,
  OTHER_PROOFS,
  OTHER_ROUTES,
  REWRITE_ROUTES,
  SCENARIO_DESIGN,
  UNDOCUMENTED_V1,
  type ApiArea,
} from "./map.ts";
import {
  operationKey,
  readBrowserTests,
  readRewriteTests,
  readOperations,
  readScenarios,
  REPOSITORY,
  SOURCES,
  shape,
  type Operation,
} from "./sources.ts";

export const INVENTORY_FILE = new URL("../../spec/parity-inventory.md", import.meta.url);

type ApiRow = {
  method: string;
  path: string;
  browser: boolean;
  /** How `/api/v1` serves it: `documented`, `undocumented`, a rewrite route, or `same path` when only the rewrite does. */
  v1: string;
  provedBy: readonly string[];
  area: ApiArea | undefined;
};

function apiRows(): ApiRow[] {
  const coverage = readCoverage().operations;
  const browser = readOperations(SOURCES.browserApi);
  const v1 = [
    ...readOperations(SOURCES.publicApi).map((operation) => ({ operation, v1: "documented" })),
    ...UNDOCUMENTED_V1.map((operation) => ({ operation, v1: "undocumented" })),
  ];
  const browserKeys = new Set(browser.map(operationKey));
  const v1Keys = new Set(v1.map(({ operation }) => operationKey(operation)));
  const row = (operation: Operation, v1Route: string, provedBy: readonly string[]): ApiRow => ({
    ...operation,
    browser: browserKeys.has(operationKey(operation)),
    v1: v1Route,
    provedBy,
    area: API_AREAS.find((area) => area.match.test(shape(operation.path))),
  });
  return [
    ...v1.map(({ operation, v1: served }) =>
      row(operation, served, coverage[`${operation.method} ${operation.path}`] ?? []),
    ),
    ...browser
      .filter((operation) => !v1Keys.has(operationKey(operation)))
      .map((operation) =>
        row(
          operation,
          REWRITE_ROUTES[operationKey(operation)] ?? "same path",
          coverage[`${operation.method} ${operation.path}`] ?? [],
        ),
      ),
  ].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

/** Rows and entries without a mapping, and mappings that name nothing that exists. */
export function problems(): string[] {
  const found: string[] = [];
  for (const row of apiRows())
    if (row.area === undefined) found.push(`No API area for ${row.method} ${row.path}`);
  const tests = new Set(readBrowserTests().map((test) => test.file));
  for (const file of tests) if (!(file in BROWSER_TESTS)) found.push(`No mapping for web/tests/${file}`);
  for (const file of Object.keys(BROWSER_TESTS))
    if (!tests.has(file)) found.push(`Mapped test is gone: ${file}`);
  const rewrite = readRewriteTests();
  for (const [file, proofs] of Object.entries(PROVED_IN_REWRITE)) {
    if (!tests.has(file)) found.push(`Proved test is gone: ${file}`);
    for (const proof of proofs)
      if (!rewrite.has(proof)) found.push(`No browser test ${proof} in the rewrite, for ${file}`);
  }
  const scenarios = new Set(readScenarios().map((scenario) => scenario.name));
  for (const name of scenarios)
    if (!(name in SCENARIO_DESIGN)) found.push(`No design sections for scenario ${name}`);
  for (const name of Object.keys(SCENARIO_DESIGN))
    if (!scenarios.has(name)) found.push(`Mapped scenario is gone: ${name}`);
  for (const area of API_AREAS)
    if (!apiRows().some((row) => row.area === area)) found.push(`API area matches nothing: ${area.title}`);
  return found;
}

/** The operations of the rewrite's own contract, with unnamed path parameters. */
const rewriteRoutes = (): Set<string> =>
  new Set(
    Object.entries(nextContract().paths).flatMap(([path, operations]) =>
      Object.keys(operations).map((method) => `${method.toUpperCase()} ${shape(path)}`),
    ),
  );

const sections = (design: readonly string[]) => design.map((section) => `§${section}`).join(", ");
const code = (text: string) => `\`${text}\``;
const scenarioExists = (name: string) => existsSync(join(REPOSITORY, SOURCES.scenarios, `${name}.test.ts`));

function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) =>
    `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

export function renderInventory(): string {
  const rows = apiRows();
  const browserTests = readBrowserTests();
  const scenarios = readScenarios();
  const proved = rows.filter((row) => row.provedBy.length > 0).length;
  const inRewrite = rewriteRoutes();
  const served = (row: ApiRow) =>
    inRewrite.has(shape(row.v1.includes("/") ? row.v1 : `${row.method} ${row.path}`));
  const stateOf = (name: string): string => {
    const scenario = scenarios.find((entry) => entry.name === name);
    if (scenario === undefined) return "to write";
    return scenario.targets.includes("next") ? "runs on the rewrite" : "exists";
  };
  const v1Count = rows.filter((row) => row.v1 === "documented" || row.v1 === "undocumented").length;
  const out: string[] = [];
  out.push(
    "# Parity inventory",
    "",
    "Generated by `node tools/parity/inventory.ts` from the current app; do not edit",
    "it by hand. The design sections and planned proofs come from",
    "`tools/parity/map.ts`, and which operations the existing scenarios call comes",
    "from a traced scenario run (`tools/parity/scenario-coverage.generated.json`, see",
    "`tools/parity/coverage.ts`). `npm test` fails when a row has no mapping or the",
    "file is out of date.",
    "",
    "Sources: `docs/contracts/openapi-v1.json` (the browser API), `docs/contracts/public-api-v1.json`",
    "(`/api/v1`), the routes the current app registers outside them, the scenario files in",
    "`tests/integration/scenarios/` and the Playwright spec files in `web/tests/`.",
    "Section numbers (§) refer to `design_v2.md`.",
    "",
    "## Summary",
    "",
    table(
      ["Part", "Rows", "Proved today"],
      [
        [
          "API operations",
          `${rows.length} (${v1Count} under \`/api/v1\`, ${rows.length - v1Count} only in the browser API)`,
          `${proved} called by an existing scenario; ${rows.filter(served).length} served by the rewrite`,
        ],
        ["Routes outside the OpenAPI files", `${OTHER_ROUTES.length}`, "—"],
        [
          "Scenario files",
          `${scenarios.length} (${scenarios.reduce((n, s) => n + s.titles.length, 0)} scenario definitions)`,
          "each runs against the current app or the rewrite",
        ],
        [
          "Browser test files",
          `${browserTests.length}`,
          `each runs against the current app; ${Object.keys(PROVED_IN_REWRITE).length} proved in the rewrite`,
        ],
      ],
    ),
    "",
    "Under decision W3 the browser API goes away: the rewrite serves every row under",
    "`/api/v1`. A row's planned proof is its area's parity scenario, which runs over",
    "HTTP against both apps. An area whose scenario file does not exist yet names the",
    "scenario to write.",
    "",
    "## Planned proofs",
    "",
    "### API scenarios",
    "",
    table(
      ["Scenario", "State", "Design", "Rows", "Proved today", "In the rewrite"],
      API_AREAS.map((area) => {
        const owned = rows.filter((row) => row.area === area);
        return [
          code(area.scenario),
          stateOf(area.scenario),
          sections(area.design),
          `${owned.length}`,
          `${owned.filter((row) => row.provedBy.length > 0).length}`,
          `${owned.filter(served).length}`,
        ];
      }),
    ),
    "",
    "### Browser journeys and other proofs",
    "",
    table(
      ["Proof", "Design", "What it proves", "Browser test files"],
      [
        ...Object.entries(JOURNEYS).map(([id, journey]) => [
          code(id),
          sections(journey.design),
          journey.proves,
        ]),
        ...Object.entries(OTHER_PROOFS).map(([id, proves]) => [code(id), "—", proves]),
      ].map((cells) => [
        ...cells,
        `${Object.values(BROWSER_TESTS).filter((test) => code(test.proof) === cells[0]).length}`,
      ]),
    ),
    "",
    "## API operations",
  );
  for (const area of API_AREAS) {
    const owned = rows.filter((row) => row.area === area);
    out.push(
      "",
      `### ${area.title}`,
      "",
      `Design ${sections(area.design)}. Planned proof: scenario ${code(area.scenario)}${scenarioExists(area.scenario) ? "" : " (to write)"}.`,
      "",
      table(
        ["Method", "Path", "Browser API", "`/api/v1`", "Rewrite", "Proved today by"],
        owned.map((row) => [
          row.method,
          code(row.path),
          row.browser ? "yes" : "—",
          row.v1,
          served(row) ? "yes" : "—",
          row.provedBy.map(code).join(", ") || "—",
        ]),
      ),
    );
  }
  out.push(
    "",
    "## Routes outside the OpenAPI files",
    "",
    "Found in the current app's route table (`buildI6Harness` with the public API, 2026-12-28) and in",
    "`src/bootstrap/http.ts` for the production-only routes.",
    "",
    table(
      ["Method", "Path", "In the rewrite", "Design", "Planned proof"],
      OTHER_ROUTES.map((route) => [
        route.method,
        code(route.path),
        route.keptAs,
        sections(route.design),
        code(route.proof),
      ]),
    ),
    "",
    "## Scenarios",
    "",
    "Each scenario file runs over HTTP; the runner's `targets` option says against which app.",
    "",
    table(
      ["File", "Scenarios", "Runs against", "Design"],
      scenarios.map((scenario) => [
        code(scenario.name),
        `${scenario.titles.length}`,
        scenario.targets.join(", "),
        sections(SCENARIO_DESIGN[scenario.name] ?? []),
      ]),
    ),
    "",
    "## Browser tests",
    "",
    table(
      ["File", "First test", "Design", "Planned proof", "Proved in the rewrite by"],
      browserTests.map((test) => {
        const mapped = BROWSER_TESTS[test.file];
        const title = test.firstTest.length > 90 ? `${test.firstTest.slice(0, 89)}…` : test.firstTest;
        return [
          code(test.file),
          title,
          mapped ? sections([mapped.design]) : "—",
          mapped ? code(mapped.proof) : "—",
          (PROVED_IN_REWRITE[test.file] ?? []).map(code).join(", ") || "—",
        ];
      }),
    ),
    "",
    "## Findings",
    "",
    ...FINDINGS.map((finding) => `- ${finding}`),
    "",
  );
  return out.join("\n");
}

if (import.meta.main) {
  const found = problems();
  if (found.length > 0) throw new Error(`The inventory is incomplete:\n${found.join("\n")}`);
  const markdown = renderInventory();
  if (process.argv.includes("--check")) {
    if (readFileSync(INVENTORY_FILE, "utf8") !== markdown)
      throw new Error("spec/parity-inventory.md is out of date: run node tools/parity/inventory.ts");
  } else writeFileSync(INVENTORY_FILE, markdown);
}

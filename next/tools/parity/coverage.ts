/**
 * Records which operations of the current app the existing scenarios call, from the
 * request timelines of a traced scenario run against the current app:
 *
 *   SWEETROLL_SCENARIO_TRACE=1 TEST_DATABASE_URL=… npx vitest run tests/integration/scenarios \
 *     --no-file-parallelism --silent=false --reporter=default > scenario-trace.log   # from the repository root
 *   node tools/parity/coverage.ts scenario-trace.log               # from next/
 */
import { readFileSync, writeFileSync } from "node:fs";

import { UNDOCUMENTED_V1 } from "./map.ts";
import {
  operationKey,
  readOperations,
  readScenarios,
  scenarioOfTitle,
  SOURCES,
  type Operation,
} from "./sources.ts";

export const COVERAGE_FILE = new URL("./scenario-coverage.generated.json", import.meta.url);

export type Coverage = { recordedAt: string; operations: Record<string, string[]> };

const routeOf = (operation: Operation) => `${operation.method} ${operation.path}`;

/** The operation a traced request line called. */
export function matchOperation(
  operations: readonly Operation[],
  method: string,
  path: string,
): Operation | undefined {
  return operations.find(
    (operation) =>
      operation.method === method &&
      new RegExp(
        `^${operation.path.replace(/[.*+?^()|[\]\\]/g, "\\$&").replace(/\{[^}]+\}/g, "[^/]+")}$`,
      ).test(path),
  );
}

export function coverageFromTrace(trace: string, recordedAt: string): Coverage {
  const v1 = [...readOperations(SOURCES.publicApi), ...UNDOCUMENTED_V1];
  const inV1 = new Set(v1.map(operationKey));
  // A browser session and a display call routes that the public API lacks.
  const operations = [
    ...v1,
    ...readOperations(SOURCES.browserApi).filter((operation) => !inV1.has(operationKey(operation))),
  ];
  const scenarios = readScenarios();
  const covered = new Map<string, Set<string>>();
  let current: string | undefined;
  for (const line of trace.split("\n")) {
    const header = line.match(/Request timeline for (.*):$/);
    if (header) {
      current = scenarioOfTitle(scenarios, header[1] ?? "");
      continue;
    }
    const request = line.match(/\| ([A-Z]+) (\/\S*) → (\d+)/);
    // A token without the scope shows that a route is there, not what it does.
    if (current === undefined || !request || request[3] === "403") continue;
    const operation = matchOperation(operations, request[1] ?? "", request[2] ?? "");
    if (operation === undefined) throw new Error(`No operation for ${request[1]} ${request[2]}`);
    covered.set(routeOf(operation), (covered.get(routeOf(operation)) ?? new Set()).add(current));
  }
  return {
    recordedAt,
    operations: Object.fromEntries(
      [...covered].sort(([a], [b]) => a.localeCompare(b)).map(([route, names]) => [route, [...names].sort()]),
    ),
  };
}

export function readCoverage(): Coverage {
  return JSON.parse(readFileSync(COVERAGE_FILE, "utf8")) as Coverage;
}

if (import.meta.main) {
  const [file] = process.argv.slice(2);
  if (file === undefined) throw new Error("Usage: node tools/parity/coverage.ts <scenario trace log>");
  const coverage = coverageFromTrace(readFileSync(file, "utf8"), new Date().toISOString().slice(0, 10));
  if (Object.keys(coverage.operations).length === 0) throw new Error(`${file} holds no request timelines`);
  writeFileSync(COVERAGE_FILE, `${JSON.stringify(coverage, null, 2)}\n`);
  console.info(`${Object.keys(coverage.operations).length} operations covered`);
}

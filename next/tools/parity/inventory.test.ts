import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { matchOperation, readCoverage } from "./coverage.ts";
import { INVENTORY_FILE, problems, renderInventory } from "./inventory.ts";
import { UNDOCUMENTED_V1 } from "./map.ts";
import { currentAppPresent, readOperations, readScenarios, scenarioOfTitle, SOURCES } from "./sources.ts";

describe.skipIf(!currentAppPresent())("parity inventory", () => {
  it("maps every operation, scenario and browser test, and names nothing that is gone", () => {
    expect(problems()).toEqual([]);
  });

  it("is up to date: run node tools/parity/inventory.ts after changing the map or the current app", () => {
    expect(readFileSync(INVENTORY_FILE, "utf8")).toBe(renderInventory());
  });

  it("records coverage only for operations that exist", () => {
    const routes = new Set(
      [...readOperations(SOURCES.publicApi), ...UNDOCUMENTED_V1, ...readOperations(SOURCES.browserApi)].map(
        (op) => `${op.method} ${op.path}`,
      ),
    );
    for (const route of Object.keys(readCoverage().operations)) expect(routes).toContain(route);
  });

  it("finds a traced request's operation and a templated scenario title's file", () => {
    const operations = readOperations(SOURCES.publicApi);
    expect(matchOperation(operations, "GET", "/campaigns/3f0c/activity")).toEqual({
      method: "GET",
      path: "/campaigns/{campaignId}/activity",
    });
    expect(matchOperation(operations, "GET", "/campaigns/3f0c/activity/extra")).toBeUndefined();
    expect(
      scenarioOfTitle(
        readScenarios(),
        "custom dice: Glass Observatory publishes, rolls and exports its faces",
      ),
    ).toBe("custom-dice");
  });
});

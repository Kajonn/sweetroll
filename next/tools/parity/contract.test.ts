import { describe, expect, it } from "vitest";

import { compareContracts, currentContract, nextContract } from "./contract.ts";
import { currentAppPresent } from "./sources.ts";

describe.skipIf(!currentAppPresent())("contract parity", () => {
  it("keeps the current app's shapes, except where a decision says otherwise", () => {
    const { compared, unexplained, unused } = compareContracts(currentContract(), nextContract());
    expect(unexplained).toEqual([]);
    expect(unused).toEqual([]);
    expect(compared.length).toBeGreaterThanOrEqual(22);
  });

  it("reports a changed field, status and parameter", () => {
    const changed = structuredClone(nextContract());
    const list = changed.paths["/systems"]?.get as {
      responses: Record<string, unknown>;
      parameters: unknown[];
    };
    list.responses = { 201: list.responses[200] };
    list.parameters.pop();
    const page = changed.components.schemas.SystemPage as { properties: Record<string, unknown> };
    delete page.properties.nextCursor;
    const found = compareContracts(currentContract(), changed).unexplained;
    expect(found).toHaveLength(3);
    expect(found.join("\n")).toContain("listSystems /parameters/query cursor");
    expect(found.join("\n")).toContain("listSystems /response/properties/nextCursor");
    expect(found.join("\n")).toContain('listSystems /status: "200" ≠ "201"');
  });
});

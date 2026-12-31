import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { openApiDocument, openApiText } from "./openapi.ts";
import { apiRoutes } from "./routes.ts";

describe("OpenAPI document", () => {
  it("is committed up to date: run npm run openapi after changing a contract", () => {
    expect(readFileSync(new URL("../openapi.json", import.meta.url), "utf8")).toBe(openApiText());
  });

  it("names each operation once, and every parameter in a path", () => {
    expect(new Set(apiRoutes.map((route) => route.id)).size).toBe(apiRoutes.length);
    expect(new Set(apiRoutes.map((route) => `${route.method} ${route.path}`)).size).toBe(apiRoutes.length);
    for (const route of apiRoutes) {
      const named = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      expect(Object.keys(route.params?.properties ?? {}), route.id).toEqual(named);
    }
  });

  it("refers only to components it has", () => {
    const document = openApiDocument();
    const references = [...JSON.stringify(document).matchAll(/"#\/components\/(\w+)\/(\w+)"/g)];
    expect(references.length).toBeGreaterThan(0);
    for (const [, group, name] of references) {
      const components = document.components as Record<string, Record<string, unknown>>;
      expect(components[group ?? ""]?.[name ?? ""], `${group}/${name}`).toBeDefined();
    }
  });
});

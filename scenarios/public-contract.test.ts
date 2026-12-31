import { randomUUID } from "node:crypto";

import { expect } from "vitest";

import { scenario } from "./runner.ts";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Operation = { operationId: string; "x-required-scopes"?: string[]; responses: Record<string, unknown> };
type Document = {
  openapi: string;
  servers: Array<{ url: string }>;
  paths: Record<string, Record<string, Operation>>;
};

/**
 * The published contract describes the server that publishes it. Every
 * operation in it exists and asks for the scope that it names: a token
 * without that scope gets 403 with the scope, never 404.
 */
scenario(
  "Public contract: every documented operation exists and asks for its scope",
  async ({ actor, phase }) => {
    await phase("Read the contract");
    const systems = await actor("eve", ["systems:read"]);
    const campaigns = await actor("bob", ["campaigns:read"]);
    const document = await systems.json<Document>("GET /openapi.json");
    expect(document).toMatchObject({ openapi: "3.1.0", servers: [{ url: "/api/v1" }] });
    const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, operation]) => ({
        path,
        method: method.toUpperCase() as Method,
        operation,
      })),
    );
    expect(operations.length).toBeGreaterThan(30);
    const ids = operations.map(({ operation }) => operation.operationId);
    expect(new Set(ids).size).toBe(ids.length);

    await phase("Call every operation without its scope");
    for (const { path, method, operation } of operations) {
      const required = operation["x-required-scopes"] ?? [];
      if (required.length === 0) continue;
      expect(Object.keys(operation.responses), operation.operationId).toContain("403");
      const outsider = required.includes("systems:read") ? campaigns : systems;
      const line = `${method} ${path.replace(/\{\w+\}/g, randomUUID())}` as `GET /${string}`;
      expect((await outsider.refused(line, 403)).code, operation.operationId).toBe("insufficient_scope");
    }
  },
  { usesFixture: false },
);

import { apiRoutes, developmentRoutes, type RouteContract } from "@sweetroll/contracts";
import { openApiDocument } from "@sweetroll/contracts/openapi";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, type TestApi } from "../testing/api.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";

describe.skipIf(!hasTestDatabase)("the whole API", () => {
  let db: TestDatabase;
  let api: TestApi;

  beforeAll(async () => {
    db = await createTestDatabase();
    api = await buildTestApi(db.pool);
  });
  afterAll(async () => {
    await api?.app.close();
    await db?.drop();
  });

  const url = (prefix: string, { path }: RouteContract) =>
    `/api/${prefix}${path.replace(/\{(\w+)\}/g, ":$1")}`;

  it("serves every route that has a contract", () => {
    const missing = [
      ...Object.values(apiRoutes).map((contract) => ({ contract, prefix: "v1" })),
      ...Object.values(developmentRoutes).map((contract) => ({ contract, prefix: "dev" })),
    ].filter(
      ({ contract, prefix }) => !api.app.hasRoute({ method: contract.method, url: url(prefix, contract) }),
    );
    expect(missing.map(({ contract }) => contract.id)).toEqual([]);
  });

  it("publishes the document that its contracts make", async () => {
    const client = await clientFor(api.app, "ada");
    expect((await client.call("GET", "/openapi.json")).body).toEqual(
      JSON.parse(JSON.stringify(openApiDocument())),
    );
  });
});

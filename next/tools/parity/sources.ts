import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The repository root, which holds the current app next to `next/`. */
export const REPOSITORY = new URL("../../../", import.meta.url).pathname;

export const SOURCES = {
  browserApi: "docs/contracts/openapi-v1.json",
  publicApi: "docs/contracts/public-api-v1.json",
  scenarios: "tests/integration/scenarios",
  browserTests: "web/tests",
} as const;

export type Operation = { method: string; path: string };

/** A path with its parameter names blanked, so `/campaigns/{id}` and `/campaigns/{campaignId}` compare equal. */
export function shape(path: string): string {
  return path.replace(/\{[^}]+\}/g, "{}");
}

export const operationKey = (operation: Operation) => `${operation.method} ${shape(operation.path)}`;

export function readOperations(file: string): Operation[] {
  const document = JSON.parse(readFileSync(join(REPOSITORY, file), "utf8")) as {
    paths: Record<string, Record<string, unknown>>;
  };
  return Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.keys(methods)
      .filter((method) => ["get", "post", "put", "patch", "delete"].includes(method))
      .map((method) => ({ method: method.toUpperCase(), path })),
  );
}

export type ScenarioFile = { name: string; titles: string[]; targets: string[] };

/** The scenario files, each with its scenario titles and the apps it runs against. */
export function readScenarios(): ScenarioFile[] {
  const directory = join(REPOSITORY, SOURCES.scenarios);
  return readdirSync(directory)
    .filter((file) => file.endsWith(".test.ts"))
    .sort()
    .map((file) => {
      const source = readFileSync(join(directory, file), "utf8");
      const titles = [...source.matchAll(/scenario\(\s*(["`])((?:(?!\1).)*)\1/g)].map(
        (match) => match[2] ?? "",
      );
      const options = [...source.matchAll(/targets: \[([^\]]*)\]/g)].map((match) => match[1] ?? "");
      // A scenario that names no target runs against the current app.
      const runsAgainst = options.length < titles.length ? [...options, '"old"'] : options;
      const targets = ["old", "next"].filter((target) =>
        runsAgainst.some((option) => option.includes(`"${target}"`)),
      );
      return {
        name: file.replace(/\.test\.ts$/, ""),
        titles,
        targets,
      };
    });
}

/** The scenario file a traced scenario title comes from; titles may hold `${…}` parts. */
export function scenarioOfTitle(scenarios: readonly ScenarioFile[], title: string): string | undefined {
  const pattern = (template: string) =>
    new RegExp(`^${template.replace(/[.*+?^()|[\]\\]/g, "\\$&").replace(/\$\{[^}]*\}/g, ".+")}$`);
  return scenarios.find((scenario) => scenario.titles.some((template) => pattern(template).test(title)))
    ?.name;
}

export type BrowserTestFile = { file: string; firstTest: string };

/** The Playwright spec files under `web/tests`, each with the title of its first test. */
export function readBrowserTests(): BrowserTestFile[] {
  const root = join(REPOSITORY, SOURCES.browserTests);
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((folder) =>
      readdirSync(join(root, folder.name))
        .filter((file) => file.endsWith(".spec.ts"))
        .map((file) => `${folder.name}/${file}`),
    )
    .sort()
    .map((file) => {
      const source = readFileSync(join(root, file), "utf8");
      const first = source.match(/\btest(?:\.(?:only|skip|fixme|fail))?\(\s*(["'`])((?:(?!\1).)*)\1/);
      return { file, firstTest: first?.[2] ?? "" };
    });
}

/** The names of the browser tests of the rewrite. */
export const readRewriteTests = (): ReadonlySet<string> =>
  new Set(
    ["app", "deployed", "stories"]
      .flatMap((folder) => readdirSync(join(REPOSITORY, "next/apps/web/tests", folder)))
      .filter((file) => file.endsWith(".spec.ts"))
      .map((file) => file.replace(".spec.ts", "")),
  );

export const currentAppPresent = () => existsSync(join(REPOSITORY, SOURCES.browserApi));

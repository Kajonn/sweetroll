import { expect } from "vitest";

import { validDocument } from "../package/schema/test-values.ts";
import type { SystemDocumentV1, SystemPackageV1 } from "../package/schema/index.ts";
import { compileDocument } from "../language/compile-document.ts";
import { PublishedPackageCorruptError, createFixturePublishedPackageLoader } from "./package-loader.ts";
import { createSystemRuntime } from "./runtime.ts";
import type { RuntimeResolution, SystemRuntime } from "./runtime.ts";

// Shared setup for the runtime tests.

export function captureCorruption(decode: () => unknown): PublishedPackageCorruptError {
  try {
    decode();
  } catch (error) {
    expect(error).toBeInstanceOf(PublishedPackageCorruptError);
    return error as PublishedPackageCorruptError;
  }
  throw new Error("Expected published package corruption");
}

export function compileRuntimePackage(document: SystemDocumentV1): SystemPackageV1 {
  document.expressions = document.expressions.filter((expression) => expression.id !== "title_expr");
  const result = compileDocument(document, {
    systemId: "00000000-0000-4000-8000-000000000001",
    versionId: "00000000-0000-4000-8000-000000000002",
    semanticVersion: "1.0.0",
  });
  if (!result.ok) throw new Error(`Fixture did not compile: ${JSON.stringify(result.diagnostics)}`);
  return result.value;
}

export function createRuntime(packageValue: SystemPackageV1): SystemRuntime {
  return createSystemRuntime({
    loadPackage: createFixturePublishedPackageLoader([packageValue]),
    authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
  });
}

export async function initialize(
  runtime: SystemRuntime,
  packageValue: SystemPackageV1,
): Promise<RuntimeResolution> {
  const hasName = packageValue.entities
    .find((entity) => entity.id === "character")
    ?.fields.some((field) => field.id === "name");
  const result = await runtime.resolve({
    versionId: packageValue.versionId,
    entityId: "character",
    intent: { kind: "initialize", ...(hasName ? { values: { name: "Hero" } } : {}) },
  });
  if (!result.ok) throw new Error(`Initialization failed: ${result.error.code}`);
  return result.value;
}

export function allFieldDocument(): SystemDocumentV1 {
  const document = validDocument();
  document.sheets[0]!.sections[0]!.elements = [
    { kind: "heading", id: "stats_heading", text: "Stats", level: 2 },
    { kind: "field", id: "name_element", fieldId: "name" },
    { kind: "field", id: "modifier_element", fieldId: "modifier" },
    { kind: "field", id: "speed_element", fieldId: "speed" },
    { kind: "field", id: "ready_element", fieldId: "ready" },
    { kind: "field", id: "role_element", fieldId: "role" },
    { kind: "field", id: "talents_element", fieldId: "talents" },
    { kind: "resource", id: "health_element", resourceId: "health" },
    { kind: "field", id: "defense_element", fieldId: "defense" },
    { kind: "field", id: "portrait_element", fieldId: "portrait" },
    { kind: "action", id: "check_element", actionId: "check" },
  ];
  return document;
}

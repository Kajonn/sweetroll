import type { Assessment } from "@sweetroll/contracts";
import { assessDocument, documentDiagnosticPointers } from "@sweetroll/rules/authoring";
import type { PackageDiagnostic, SystemDocumentV1 } from "@sweetroll/rules/package";
import { type CommandFailure, failure } from "../../kernel/command.ts";
import type { Finding } from "./art.ts";

/** A finding of the rules package, with a JSON Pointer or an empty path. */
export const toFinding = ({
  code,
  path,
  message,
}: Omit<PackageDiagnostic, "code"> & { code: string }): Finding => ({
  code,
  path: path.startsWith("/") ? path : "",
  message,
  severity: "error",
});

export type AssessedSystem = {
  /** Null when the document has the wrong shape; such a draft is not saved. */
  readonly document: SystemDocumentV1 | null;
  readonly assessment: Assessment;
};

/** Checks a whole system document: its shape, its references and every formula. */
export function assessSystem(input: unknown): AssessedSystem {
  const { document, assessment } = assessDocument(input);
  const diagnostics = documentDiagnosticPointers(document, assessment.diagnostics).map(toFinding);
  return { document, assessment: { valid: assessment.ok, diagnostics } };
}

export const invalidPackage = (
  diagnostics: readonly Finding[],
  message = "The rules are not valid.",
): CommandFailure => failure("unprocessable", message, { diagnostics });

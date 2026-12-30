// What a creator's tools need: checking a draft, compiling it to a package,
// comparing it with the version before and starting a draft from a package.
export { compileDocument } from "./language/compile-document.ts";
export { type CompiledExtension, compileExtensionDocument } from "./language/compile-extension.ts";
export {
  type AssessedDocument,
  assessDocument,
  blankSystemDocument,
  documentChecksum,
  documentDiagnosticPointers,
  documentFromPackage,
} from "./package/assess.ts";
export {
  type CompatibilityFinding,
  compareExtensionPackages,
  comparePackages,
} from "./package/compatibility.ts";
export { calculatePackageChecksum, canonicalChecksum } from "./package/canonical.ts";

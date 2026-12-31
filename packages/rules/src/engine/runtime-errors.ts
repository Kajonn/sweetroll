import type { RuntimeResult } from "./runtime-types.ts";

// Runtime failures shared by the request handlers.

export function badRequest(message: string, definitionId?: string): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "bad_request", message, ...(definitionId === undefined ? {} : { definitionId }) },
  };
}

export function unsupportedImage(definitionId: string): RuntimeResult<never> {
  return {
    ok: false,
    error: {
      code: "unsupported_field_value",
      message: "Image field values are not supported.",
      definitionId,
    },
  };
}

export function budgetExceeded(): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "budget_exceeded", message: "This takes more dice or more steps than are allowed." },
  };
}

export function invalidPackage(definitionId: string): RuntimeResult<never> {
  return {
    ok: false,
    error: {
      code: "invalid_package",
      message: "Published package runtime references are invalid.",
      definitionId,
    },
  };
}

import { createSystemRuntime, type RuntimeError, type SystemRuntime } from "@sweetroll/rules";
import { type CommandFailure, failure } from "../../kernel/command.ts";
import type { SystemServices } from "../systems/services.ts";

/** What the character features need from the rest of the server. */
export type CharacterServices = SystemServices & {
  readonly runtime: SystemRuntime;
  /** Whether throws of simulated dice are offered. */
  readonly simulatedDice: boolean;
};

export const createCharacterServices = (deps: {
  systems: SystemServices;
  /** Seeds the dice; whoever knows it can foretell every roll. */
  rollSecret: string;
  simulatedDice?: boolean;
}): CharacterServices => ({
  ...deps.systems,
  simulatedDice: deps.simulatedDice ?? false,
  runtime: createSystemRuntime({
    loadEffective: deps.systems.packages.loadEffective,
    authoritativeRollSecret: deps.rollSecret,
  }),
});

/** What a person is told when the rules refuse something. */
export function rulesFailure(error: RuntimeError): CommandFailure {
  const { code, message, definitionId, pushReason, actionDiagnostics } = error;
  switch (code) {
    case "not_found":
      return failure("not_found", "These rules have no such version or kind of character.");
    case "invalid_reference":
      return failure("bad_request", message);
    case "internal":
      return failure("temporarily_unavailable", "The rules could not be read. Try again.");
    default: {
      const details = {
        ...(definitionId !== undefined && { definitionId }),
        ...(pushReason !== undefined && { pushReason }),
        ...(actionDiagnostics !== undefined && { actionDiagnostics }),
      };
      return failure("unprocessable", message, Object.keys(details).length === 0 ? undefined : details);
    }
  }
}

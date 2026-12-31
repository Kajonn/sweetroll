import type { CharacterPlay, Settlement } from "@sweetroll/contracts";
import type { SheetChange } from "@sweetroll/rules/estimate";
import type { Call, CallInput, CallOutput, RouteKey } from "../api/call.ts";

// What a person can do on a sheet. Each waits in the queue of its character
// and is sent as one request. The screen offers actions, pushes and rolls to
// apply only with a connection; once chosen they are as safe as the rest.

type Asked<Key extends RouteKey> =
  CallInput<Key> extends { body: infer Body } ? Omit<Body, "expectedRevision" | "idempotencyKey"> : never;

const SET_FIELD = "POST /characters/{characterId}/fields/{fieldId}/set";
const BUMP = "POST /characters/{characterId}/resources/{resourceId}/bump";
const ADJUST = "POST /characters/{characterId}/resources/{resourceId}/adjust";
const SET_RESOURCE = "PUT /characters/{characterId}/resources/{resourceId}";
const ADD = "POST /characters/{characterId}/entries";
const UPDATE = "PATCH /characters/{characterId}/entries/{entryId}";
const REMOVE = "DELETE /characters/{characterId}/entries/{entryId}";
const ACT = "POST /characters/{characterId}/actions/{actionId}";
const PUSH = "POST /characters/{characterId}/rolls/{rollId}/push";
const APPLY = "POST /characters/{characterId}/resources/{resourceId}/apply-roll";

export type SheetCommand =
  | Extract<SheetChange, { kind: "setField" }>
  | ({ kind: "bumpResource"; resourceId: string } & Asked<typeof BUMP>)
  | ({ kind: "adjustResource"; resourceId: string } & Asked<typeof ADJUST>)
  | ({ kind: "setResource"; resourceId: string } & Asked<typeof SET_RESOURCE>)
  /** `label` is what the sheet calls the entry until the server names it. */
  | ({ kind: "addEntry"; label: string } & Asked<typeof ADD>)
  | ({ kind: "updateEntry"; entryId: string } & Asked<typeof UPDATE>)
  | { kind: "removeEntry"; entryId: string }
  | ({ kind: "act"; actionId: string } & Asked<typeof ACT>)
  /** `actionId` is the action of the roll, for what the screen calls it. */
  | { kind: "push"; rollId: string; actionId: string; entryId?: string }
  /** `total` is what the roll came to. */
  | ({ kind: "applyRoll"; resourceId: string; total: number } & Asked<typeof APPLY>);

export type Answer = Partial<CallOutput<typeof ACT>> & { characterId: string; revision: number };

/** What the sheet can show of a command before the server answers. A roll shows nothing. */
export function changeOf(command: SheetCommand): SheetChange | undefined {
  if (command.kind === "act" || command.kind === "push") return undefined;
  if (command.kind !== "applyRoll") return command;
  const { resourceId, direction, total } = command;
  return { kind: "adjustResource", resourceId, delta: direction === "add" ? total : -total };
}

/** How the dice of a roll fell on this device. */
export type Thrown = { readonly attemptId: string; readonly settlement: Settlement };

/** A command on its way to the server. */
export type Order = {
  readonly call: Call;
  readonly characterId: string;
  readonly command: SheetCommand;
  readonly meta: { readonly expectedRevision: number; readonly idempotencyKey: string };
  /** The character as the server last told it. */
  readonly play: CharacterPlay | undefined;
  /** Its dice fell already, when it was sent before. */
  readonly thrown: Thrown | undefined;
  /** Keeps how the dice fell, before the server hears of it. */
  keep(thrown: Thrown): Promise<void>;
  /** Nobody looks at the character any more. */
  readonly left: AbortSignal;
};
export type Send = (order: Order) => Promise<Answer>;

export const send: Send = ({ call, characterId, command, meta }) => {
  switch (command.kind) {
    case "setField": {
      const { fieldId, value } = command;
      return call(SET_FIELD, {
        params: { characterId, fieldId },
        body: { value, ...meta },
      });
    }
    case "bumpResource": {
      const { resourceId, direction } = command;
      return call(BUMP, {
        params: { characterId, resourceId },
        body: { direction, ...meta },
      });
    }
    case "adjustResource": {
      const { resourceId, delta } = command;
      return call(ADJUST, {
        params: { characterId, resourceId },
        body: { delta, ...meta },
      });
    }
    case "setResource": {
      const { kind: _, resourceId, ...amounts } = command;
      return call(SET_RESOURCE, {
        params: { characterId, resourceId },
        body: { ...amounts, ...meta },
      });
    }
    case "addEntry": {
      const { kind: _, label: __, ...entry } = command;
      return call(ADD, { params: { characterId }, body: { ...entry, ...meta } });
    }
    case "updateEntry": {
      const { kind: _, entryId, ...changes } = command;
      return call(UPDATE, {
        params: { characterId, entryId },
        body: { ...changes, ...meta },
      });
    }
    case "removeEntry": {
      const { entryId } = command;
      return call(REMOVE, {
        params: { characterId, entryId },
        body: meta,
      });
    }
    case "act": {
      const { kind: _, actionId, ...how } = command;
      return call(ACT, { params: { characterId, actionId }, body: { ...how, ...meta } });
    }
    case "push":
      return call(PUSH, { params: { characterId, rollId: command.rollId }, body: meta });
    case "applyRoll": {
      const { resourceId, rollId, direction } = command;
      return call(APPLY, { params: { characterId, resourceId }, body: { rollId, direction, ...meta } });
    }
  }
};

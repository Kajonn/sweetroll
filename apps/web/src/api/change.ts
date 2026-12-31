import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { ApiError, type CallInput, type CallOutput, type RouteKey } from "./call.ts";
import { useCall } from "./client.ts";

/** How long a file may take on its way, also over a slow connection. */
export const UPLOAD_MS = 120_000;

export type Keyed<Key extends RouteKey> =
  CallInput<Key> extends { readonly body: { idempotencyKey: string } } ? Key : never;
/** Of each of several bodies on its own. */
type Unkeyed<Body> = Body extends unknown ? Omit<Body, "idempotencyKey"> : never;
type KeysOfAny<Body> = Body extends unknown ? keyof Body : never;
/** What a change asks for. Its key is made here. */
export type Change<Key extends RouteKey> =
  CallInput<Key> extends infer Input
    ? Input extends { readonly body: infer Body }
      ? Omit<Input, "body"> &
          ([KeysOfAny<Unkeyed<Body>>] extends [never]
            ? { readonly body?: undefined }
            : { readonly body: Unkeyed<Body> })
      : never
    : never;

/** A change that sets something to what it should be. Asking twice does the same as asking once, so it has no key. */
export function useUpdate<Key extends RouteKey>(
  route: Key,
  {
    onDone,
    touches = [],
  }: {
    onDone?: (answer: CallOutput<Key>, change: CallInput<Key>) => void;
    touches?: readonly QueryKey[] | undefined;
  } = {},
) {
  const call = useCall();
  const client = useQueryClient();
  return useMutation({
    // The types hold for whoever calls this; inside, the route is not known.
    mutationFn: (change: CallInput<Key>) =>
      call(route as RouteKey, change as never) as Promise<CallOutput<Key>>,
    onSuccess: (answer, change) => onDone?.(answer, change),
    onSettled: () => Promise.all(touches.map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

/** Asks for a change with a key of its own. The same change once more has the same key, until it was answered. */
export function useKeyed(route: RouteKey, timeoutMs?: number) {
  const call = useCall();
  const asked = useRef<{ text: string; key: string }>(undefined);
  return async (change: {
    readonly params?: object;
    readonly body?: object | undefined;
  }): Promise<unknown> => {
    const text = JSON.stringify(change);
    if (asked.current?.text !== text) asked.current = { text, key: crypto.randomUUID() };
    const input = { ...change, body: { ...change.body, idempotencyKey: asked.current.key } };
    const answer = await call(route, input as never, { ...(timeoutMs && { timeoutMs }) });
    asked.current = undefined;
    return answer;
  };
}

/** So often a change is sent when others change the same thing in the same moment. */
const TRIES = 8;

/**
 * Sends a change once more for as long as only what others did stands in its
 * way. `renew` reads what is known now, and says whether to go on with it.
 */
export async function untilCurrent<Answer>(
  send: () => Promise<Answer>,
  renew: () => Promise<boolean>,
): Promise<Answer> {
  for (let tries = 1; ; tries += 1)
    try {
      return await send();
    } catch (error) {
      const inTheWay = error instanceof ApiError && error.code === "conflict" && tries < TRIES;
      if (!inTheWay || !(await renew())) throw error;
    }
}

/**
 * A change that is made with a connection, and not kept for later. When an
 * answer is lost, asking for the same once more does it once: the server knows
 * the key again.
 */
export function useChange<Key extends RouteKey>(
  route: Key & Keyed<Key>,
  {
    onDone,
    touches = [],
    after,
    timeoutMs,
  }: {
    onDone?: (answer: CallOutput<Key>, change: Change<Key>) => void;
    /** The queries that show something else afterwards, also after a refusal that says so. */
    touches?: readonly QueryKey[] | undefined;
    /** Reads again what shows the change. Its button stays busy until then. */
    after?: (() => Promise<void>) | undefined;
    timeoutMs?: number | undefined;
  } = {},
) {
  const client = useQueryClient();
  const ask = useKeyed(route, timeoutMs);
  return useMutation({
    // The types hold for whoever calls this; inside, the route is not known.
    mutationFn: (change: Change<Key>) => ask(change as object) as Promise<CallOutput<Key>>,
    onSuccess: (answer, change) => onDone?.(answer, change),
    onSettled: () =>
      Promise.all([after?.(), ...touches.map((queryKey) => client.invalidateQueries({ queryKey }))]),
  });
}

import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import type { CallInput, CallOutput, RouteKey } from "./call.ts";
import { useCall } from "./client.ts";

type Keyed<Key extends RouteKey> =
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
  const call = useCall();
  const client = useQueryClient();
  const asked = useRef<{ text: string; key: string }>(undefined);
  return useMutation({
    mutationFn: async (change: Change<Key>): Promise<CallOutput<Key>> => {
      const text = JSON.stringify(change);
      if (asked.current?.text !== text) asked.current = { text, key: crypto.randomUUID() };
      // The types hold for whoever calls this; inside, the route is not known.
      const given = change as { readonly body?: object };
      const input = { ...given, body: { ...given.body, idempotencyKey: asked.current.key } };
      const answer = await call(route as RouteKey, input as never, { ...(timeoutMs && { timeoutMs }) });
      asked.current = undefined;
      return answer as CallOutput<Key>;
    },
    onSuccess: (answer, change) => onDone?.(answer, change),
    onSettled: () =>
      Promise.all([after?.(), ...touches.map((queryKey) => client.invalidateQueries({ queryKey }))]),
  });
}

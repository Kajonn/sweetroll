import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { ApiError } from "../api/call.ts";
import type { AccountStore } from "./store.ts";

type Options<Value> = {
  /** Whether what is kept will do, so that the server is not asked. */
  readonly enough?: (kept: Value) => boolean;
  /** What of an answer may stay on this device. */
  readonly keep?: (value: Value) => Value;
  /** Under what it is kept, when that is not the key of the query. */
  readonly keptAs?: QueryKey;
};

/**
 * A query that also works without a network: it shows what this device kept,
 * then asks the server and keeps the answer. What the account may no longer
 * see is removed.
 */
export function storedRead<Value>(
  openStore: () => Promise<AccountStore>,
  read: (signal: AbortSignal) => Promise<Value>,
  { enough = () => false, keep = (value) => value, keptAs }: Options<Value> = {},
) {
  return async (context: {
    client: QueryClient;
    queryKey: QueryKey;
    signal: AbortSignal;
  }): Promise<Value> => {
    const { client, queryKey, signal } = context;
    const key = JSON.stringify(keptAs ?? queryKey);
    // Without storage it is an ordinary query.
    const store = await openStore().catch(() => undefined);
    if (client.getQueryData(queryKey) === undefined) {
      const kept = await store?.read(key).catch(() => undefined);
      if (kept && enough(kept.value as Value)) return kept.value as Value;
      if (kept) client.setQueryData(queryKey, kept.value, { updatedAt: kept.readAt });
    }
    const readAt = Date.now();
    try {
      const value = await read(signal);
      await store?.write(key, { value: keep(value), readAt }).catch(() => {});
      return value;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        await store?.write(key, undefined).catch(() => {});
        // Setting no data as data would leave the old one in place.
        client.getQueryCache().find({ queryKey, exact: true })?.setState({ data: undefined });
      }
      throw error;
    }
  };
}

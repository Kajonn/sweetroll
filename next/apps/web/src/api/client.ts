import { QueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { ApiError, type Call } from "./call.ts";

const CallContext = createContext<Call | undefined>(undefined);
export const CallProvider = CallContext.Provider;

/** Asks the server. Screens read through queries, and change things through mutations or the outbox. */
export function useCall(): Call {
  const call = useContext(CallContext);
  if (call === undefined) throw new Error("There is no CallProvider.");
  return call;
}

const RETRIES = 2;

/** What this page has read. Each account has its own, so nothing is left for the next one. */
export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Without a network a query shows what the device kept, or says at once that nothing came.
        networkMode: "always",
        refetchOnReconnect: true,
        // A refusal stays a refusal; a lost connection or a busy server is worth another try.
        retry: (failures, error) => error instanceof ApiError && error.passing && failures < RETRIES,
        retryDelay: (failures, error) =>
          Math.max(500 * 2 ** failures, (error instanceof ApiError && error.retryAfterMs) || 0),
      },
      // Nothing waits to be done later without the person knowing; that is what the outbox is for.
      mutations: { retry: false, networkMode: "always" },
    },
  });

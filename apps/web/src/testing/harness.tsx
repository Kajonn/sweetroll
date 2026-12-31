import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { Call, RouteKey } from "../api/call.ts";
import { CallProvider, createQueryClient } from "../api/client.ts";
import type { Session } from "../session/session.ts";
import { SessionProvider } from "../session/SessionContext.ts";
import { StoreProvider } from "../sync/SyncContext.ts";

/** What the server says to each question that a story asks. */
export type Answers = { readonly [Route in RouteKey]?: unknown };

/** A screen or a part of one, without a server and without storage. */
export function Harness({ answers, children }: { answers: Answers; children: ReactNode }) {
  const [client] = useState(createQueryClient);
  const call = (async (route: RouteKey) => {
    if (!(route in answers)) throw new Error(`No answer for ${route}`);
    return answers[route];
  }) as unknown as Call;
  return (
    <SessionProvider value={SIGNED_IN}>
      <CallProvider value={call}>
        <StoreProvider value={noStore}>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </StoreProvider>
      </CallProvider>
    </SessionProvider>
  );
}

const state = { status: "signed-in", trust: "fresh", account: { id: "sanna", displayName: "Sanna" } };
const SIGNED_IN = { get: () => state, subscribe: () => () => {} } as unknown as Session;

const noStore = () => Promise.reject(new Error("Stories store nothing."));

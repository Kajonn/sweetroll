import { type QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { createQueryClient } from "../api/client.ts";
import { StoreProvider, useWake } from "../sync/SyncContext.ts";
import { createStoreAccess } from "../sync/store.ts";

/** What this page has read. Each signed-in account, and nobody, has a memory of its own. */
export function Queries({ children }: { children: ReactNode }) {
  const [client] = useState<QueryClient>(createQueryClient);
  useEffect(() => () => client.clear(), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Everything that belongs to one account ends with this element. */
export function AccountScope({ accountId, children }: { accountId: string; children: ReactNode }) {
  const [store] = useState(() => createStoreAccess(accountId));
  useEffect(() => {
    store.start();
    return store.end;
  }, [store]);
  return (
    <StoreProvider value={store.open}>
      <Queries>
        <ReadAgain />
        {children}
      </Queries>
    </StoreProvider>
  );
}

/** Asks again for what was refused while the sign-in was over or the network was gone. */
function ReadAgain() {
  const queries = useQueryClient();
  useWake(useCallback(() => void queries.invalidateQueries(), [queries]));
  return null;
}

import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createCall } from "./api/call.ts";
import { CallProvider } from "./api/client.ts";
import "./design/base.css";
import { dropEarly, takeAnswer } from "./early/early.ts";
import { installWorker } from "./offline/updates.ts";
import { SessionProvider } from "./session/SessionContext.ts";
import { createSession } from "./session/session.ts";
import { followTheme } from "./session/theme.ts";
import { deleteStore } from "./sync/store.ts";

/** The first screen needs the connection for itself. */
const LATER_MS = 3_000;

/** Puts the page together: the server, who is signed in, and what is drawn with them. */
export function start(content: ReactNode): void {
  const call = createCall({
    fetch(address, options) {
      const ask = () => window.fetch(address, options);
      const early = options?.method === "GET" ? takeAnswer(String(address)) : undefined;
      return early ? early.catch(ask) : ask();
    },
    onUnauthenticated: () => session.expired(),
  });
  const session = createSession({ call, forget: deleteStore, reload: () => location.reload() });
  followTheme(session);
  void session.check();
  window.addEventListener("online", () => void session.check());

  setTimeout(() => {
    dropEarly();
    if (import.meta.env.PROD) void installWorker();
  }, LATER_MS);

  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <CallProvider value={call}>
        <SessionProvider value={session}>{content}</SessionProvider>
      </CallProvider>
    </StrictMode>,
  );
}

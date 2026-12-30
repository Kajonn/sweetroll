import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createCall } from "./api/call.ts";
import { CallProvider } from "./api/client.ts";
import "./design/base.css";
import { SessionProvider } from "./session/SessionContext.ts";
import { createSession } from "./session/session.ts";
import { followTheme } from "./session/theme.ts";
import { deleteStore } from "./sync/store.ts";

/** Puts the page together: the server, who is signed in, and what is drawn with them. */
export function start(content: ReactNode): void {
  const call = createCall({
    fetch: (...request) => window.fetch(...request),
    onUnauthenticated: () => session.expired(),
  });
  const session = createSession({ call, forget: deleteStore, reload: () => location.reload() });
  followTheme(session);
  void session.check();
  window.addEventListener("online", () => void session.check());

  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <CallProvider value={call}>
        <SessionProvider value={session}>{content}</SessionProvider>
      </CallProvider>
    </StrictMode>,
  );
}

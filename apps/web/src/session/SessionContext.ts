import { createContext, useContext, useSyncExternalStore } from "react";
import type { DeviceSetting } from "./device.ts";
import type { Account, Session, SessionState } from "./session.ts";

const SessionContext = createContext<Session | undefined>(undefined);
export const SessionProvider = SessionContext.Provider;

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (session === undefined) throw new Error("There is no SessionProvider.");
  return session;
}

export function useSessionState(): SessionState {
  const session = useSession();
  return useSyncExternalStore(session.subscribe, session.get);
}

/** The signed-in person. Only for what is drawn while someone is signed in. */
export function useAccount(): Account {
  const state = useSessionState();
  if (state.status !== "signed-in") throw new Error("Nobody is signed in.");
  return state.account;
}

export const useDeviceSetting = (setting: DeviceSetting): string | null =>
  useSyncExternalStore(setting.subscribe, setting.read);

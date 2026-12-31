import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { address } from "../api/call.ts";
import { useCall } from "../api/client.ts";
import { useSend } from "../dice/offer.ts";
import { useSessionState } from "../session/SessionContext.ts";
import { type CharacterState, type CharacterSync, createCharacterSync } from "./character-sync.ts";
import { follow } from "./follow.ts";
import type { AccountStore } from "./store.ts";

const StoreContext = createContext<(() => Promise<AccountStore>) | undefined>(undefined);
export const StoreProvider = StoreContext.Provider;

/** For a part of the app that keeps nothing on this device. */
export const keepNothing = (): Promise<AccountStore> => Promise.reject(new Error("Nothing is kept here."));

/** What this device keeps for the account that is signed in. */
export function useStore(): () => Promise<AccountStore> {
  const openStore = useContext(StoreContext);
  if (openStore === undefined) throw new Error("There is no StoreProvider.");
  return openStore;
}

/** Runs when the network is back and when someone signed in again. */
export function useWake(wake: () => void): void {
  const state = useSessionState();
  const expired = state.status === "signed-in" && state.trust === "expired";
  useEffect(() => {
    window.addEventListener("online", wake);
    return () => window.removeEventListener("online", wake);
  }, [wake]);
  useEffect(() => {
    if (!expired) return;
    return () => wake();
  }, [expired, wake]);
}

const nothing = () => {};

/** A character that follows the server while the screen shows it. Undefined during the first moment. */
export function useCharacter(characterId: string): readonly [CharacterState, CharacterSync] | undefined {
  const call = useCall();
  const openStore = useStore();
  const send = useSend();
  const [open, setOpen] = useState<{ sync: CharacterSync; wake: () => void }>();
  useEffect(() => {
    const sync = createCharacterSync({ characterId, call, openStore, send });
    const following = follow({
      url: address("/characters/{characterId}/events", { characterId }),
      onBehind: sync.refresh,
      onChange: sync.changed,
    });
    const wake = () => {
      sync.wake();
      following.wake();
    };
    setOpen({ sync, wake });
    return () => {
      following.stop();
      sync.stop();
    };
  }, [characterId, call, openStore, send]);
  useWake(open?.wake ?? nothing);
  const sync = open?.sync;
  const state = useSyncExternalStore(sync?.subscribe ?? never, () => sync?.get());
  return sync && state ? [state, sync] : undefined;
}

const never = () => nothing;

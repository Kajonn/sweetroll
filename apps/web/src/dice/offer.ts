import { useEffect, useMemo } from "react";
import { useAccount } from "../session/SessionContext.ts";
import { type Send, send } from "../sync/commands.ts";

// Where a roll becomes dice that fall. Everything else about them loads with
// the first throw, or a moment after the sheet is there.

/** An event of the window: dice of this page begin to fall. */
export const THROWN = "sweetroll-thrown";

const throwing = () => import("./throwing.ts");
/** By then the screen is drawn, and what people came for is there. */
const CALM_MS = 2_000;

/** Sends the commands of a character, and its rolls with dice where the server offers them. */
export function useSend(): Send {
  const { simulatedDice, preferences } = useAccount();
  const shows = simulatedDice && preferences.show3dDice;
  useEffect(() => {
    if (!shows) return;
    const soon = setTimeout(() => {
      throwing().then(
        ({ prepare }) => prepare(),
        () => {},
      );
    }, CALM_MS);
    return () => clearTimeout(soon);
  }, [shows]);
  return useMemo(() => {
    if (!simulatedDice) return send;
    return async (order) => {
      if (!/^(act|push)$/.test(order.command.kind)) return send(order);
      // Without the files for it, it is a roll like any other.
      const dice = await throwing().catch(() => undefined);
      return dice ? dice.throwDice(order, shows) : send(order);
    };
  }, [simulatedDice, shows]);
}

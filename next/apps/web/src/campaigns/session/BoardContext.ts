import type { ApplicableRolls } from "@sweetroll/contracts";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCall } from "../../api/client.ts";
import type { Sheet } from "../../characters/sheet/SheetContext.ts";
import { useSend } from "../../dice/offer.ts";
import { useWake } from "../../sync/SyncContext.ts";
import { useCampaign } from "../CampaignContext.ts";
import { type Board, type BoardRow, type BoardState, createBoard, type Decks } from "./board.ts";

const EMPTY: BoardState = { rows: undefined, decks: [], cut: false, problem: undefined };
const never = () => () => {};
const nothing = () => {};

/** The characters of the campaign that is open, for as long as a screen shows them. */
export function useBoard(): readonly [BoardState, Board | undefined] {
  const call = useCall();
  const send = useSend();
  const { campaignId, listen, overview } = useCampaign();
  const rules = useRef(overview);
  rules.current = overview;
  const [board, setBoard] = useState<Board>();
  useEffect(() => {
    const board = createBoard({
      campaignId,
      call,
      send,
      complete: (character, decks) => ({
        ...character,
        rules: rules.current.rules,
        campaignName: rules.current.campaign.title,
        decks,
        applicableRolls: [],
      }),
    });
    const leave = listen(board);
    setBoard(board);
    board.onBehind();
    return () => {
      leave();
      board.stop();
    };
  }, [campaignId, call, listen, send]);
  useWake(board?.wake ?? nothing);
  const state = useSyncExternalStore(board?.subscribe ?? never, () => board?.get() ?? EMPTY);
  return [state, board];
}

type Shared = {
  readonly decks: Decks;
  readonly applicableRolls: ApplicableRolls["rolls"];
};
const SharedContext = createContext<Shared>({ decks: [], applicableRolls: [] });
export const SharedProvider = SharedContext.Provider;

/** One character of the board as the parts of a sheet know it. */
export function useRowSheet({ characterId, play, state, sync }: BoardRow): Sheet {
  const { connected } = useCampaign();
  const { decks, applicableRolls } = useContext(SharedContext);
  return useMemo(() => {
    const editable = state.readOnly === undefined && play.playable && connected;
    return {
      characterId,
      play: { ...play, decks, applicableRolls },
      editable,
      connected,
      waiting: state.waiting,
      delayed: state.sync === "pending" || state.sync === "confirming" || state.sync === "signIn",
      ready: editable && state.waiting.length === 0,
      run: (command) => void sync.run(command),
      refresh: () => sync.refresh(),
    };
  }, [characterId, play, state, sync, connected, decks, applicableRolls]);
}

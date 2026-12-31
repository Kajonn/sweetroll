import type { CharacterPlay } from "@sweetroll/contracts";
import { createContext, useContext } from "react";
import { useThumbnail } from "../../pictures/pictures.ts";
import type { SheetCommand } from "../../sync/commands.ts";
import type { Queued } from "../../sync/record.ts";

/** What every part of a sheet needs to show it and to change it. */
export type Sheet = {
  readonly characterId: string;
  readonly play: CharacterPlay;
  /** This tab may change the character. */
  readonly editable: boolean;
  /** The server can be reached, so an action can start. */
  readonly connected: boolean;
  /** Commands without an answer. */
  readonly waiting: readonly Queued[];
  /** They wait for longer than a moment, so it is worth saying. */
  readonly delayed: boolean;
  /** This tab may ask the server for another change: nothing is on its way, and there is a connection. */
  readonly ready: boolean;
  run(command: SheetCommand): void;
  /** Reads the character again, and is done when the sheet shows it. */
  refresh(): Promise<void>;
};

const SheetContext = createContext<Sheet | undefined>(undefined);
export const SheetProvider = SheetContext.Provider;

export function useSheet(): Sheet {
  const sheet = useContext(SheetContext);
  if (sheet === undefined) throw new Error("There is no SheetProvider.");
  return sheet;
}

/** Whether the character is in a campaign, where others see its rolls. */
export const atTable = ({ play }: Sheet): boolean => play.character.campaign !== null;

/** The small picture of an item, its own or the one of its template. */
export function useEntryPicture(entryId: string | undefined): {
  src: string | undefined;
  description: string | undefined;
} {
  const { characterId, play } = useSheet();
  const picture = play.entryImages.find((image) => image.entryId === entryId)?.image;
  const src = useThumbnail(characterId, {
    fileId: picture?.fileId,
    ...(entryId !== undefined && { entryId }),
  });
  return { src, description: picture?.description };
}

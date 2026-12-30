import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { address, ApiError } from "../api/call.ts";
import { storedRead } from "../sync/stored-read.ts";
import { useStore } from "../sync/SyncContext.ts";

type Thumbnail = { readonly fileId: string; readonly blob: Blob };

/**
 * A small picture of a character, from this device when it is there. The
 * server lets no browser keep pictures, since who may see one can change; they
 * go with the character when it is no longer to be seen.
 */
export function useThumbnail(
  characterId: string,
  /** `entryId` for the picture of an item. */
  { fileId, entryId }: { fileId: string | undefined; entryId?: string },
): string | undefined {
  const openStore = useStore();
  const { data } = useQuery({
    queryKey: ["thumbnail", characterId, entryId ?? "portrait", fileId],
    queryFn: storedRead(openStore, (signal) => read(characterId, entryId, fileId ?? "", signal), {
      keptAs: ["thumbnail", characterId, entryId ?? "portrait"],
      enough: (kept) => kept.fileId === fileId,
    }),
    enabled: fileId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return useAddress(fileId === undefined ? undefined : data?.blob);
}

async function read(
  characterId: string,
  entryId: string | undefined,
  fileId: string,
  signal: AbortSignal,
): Promise<Thumbnail> {
  const url =
    entryId === undefined
      ? address("/characters/{characterId}/portrait/{fileId}/thumbnail", { characterId, fileId })
      : address("/characters/{characterId}/entries/{entryId}/image/{fileId}/thumbnail", {
          characterId,
          entryId,
          fileId,
        });
  const response = await fetch(url, { signal, credentials: "same-origin" }).catch((error) => {
    if (signal.aborted) throw error;
    throw new ApiError("unreachable", "The server did not answer.", 0);
  });
  if (!response.ok) throw new ApiError("not_found", "There is no such picture.", response.status);
  return { fileId, blob: await response.blob() };
}

/** An address for bytes that this page holds, until they are replaced. */
export function useAddress(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (blob === undefined) return;
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [blob]);
  return url;
}

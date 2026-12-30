import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { ApiError } from "../../api/call.ts";
import { useChange } from "../../api/change.ts";
import type { NewPicture } from "../../pictures/PictureForm.tsx";
import { withPicture } from "../document/edit.ts";
import type { Template } from "../document/types.ts";
import type { Draft } from "../draft/draft.ts";

const UPLOAD_MS = 120_000;

/**
 * Gives an item of a system or of an extension its picture. The server puts it
 * into the draft that it has, so everything has to be there first.
 */
export function useSetPicture<Document extends { templates: Template[] }>(
  /** Extensions are asked for by the same address as systems. */
  systemId: string,
  draft: Draft<Document>,
  shownBy: QueryKey,
) {
  const client = useQueryClient();
  const { mutateAsync: put } = useChange("PUT /systems/{systemId}/templates/{templateId}/image", {
    timeoutMs: UPLOAD_MS,
  });
  const { mutateAsync: remove } = useChange("DELETE /systems/{systemId}/templates/{templateId}/image");
  return useCallback(
    async (templateId: string, picture: NewPicture | undefined) => {
      if (!(await draft.flush()))
        throw draft.get().refusal ?? new ApiError("unreachable", "The draft is not saved.", 0);
      const params = { systemId, templateId };
      const { revision: expectedRevision } = draft.get();
      const { revision, image } = picture
        ? await put({ params, body: { ...picture, expectedRevision } })
        : await remove({ params, body: { expectedRevision } });
      draft.changedOnServer((document) => withPicture(document, templateId, image), revision);
      await client.invalidateQueries({ queryKey: shownBy });
    },
    [client, draft, put, remove, shownBy, systemId],
  );
}

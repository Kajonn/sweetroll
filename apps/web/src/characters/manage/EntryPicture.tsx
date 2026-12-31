import { useChange } from "../../api/change.ts";
import PictureForm from "../../pictures/PictureForm.tsx";
import type { Entry } from "../../sync/subject.ts";
import { useSheet } from "../sheet/SheetContext.ts";
import { useShown } from "./changes.ts";

/** The picture of one item, which takes the place of the one from the rules. */
export default function EntryPicture({ entry, onDone }: { entry: Entry; onDone: () => void }) {
  const { characterId, play } = useSheet();
  const { entryId, label } = entry;
  const put = useChange("PUT /characters/{characterId}/entries/{entryId}/image", useShown({ upload: true }));
  const remove = useChange("DELETE /characters/{characterId}/entries/{entryId}/image", useShown());
  const now = play.entryImages.find((image) => image.entryId === entryId);
  const params = { characterId, entryId };
  const seen = {
    expectedCharacterRevision: play.character.revision,
    expectedImageRevision: now?.revision ?? 0,
  };
  return (
    <PictureForm
      about={now?.image?.description ?? label}
      busy={put.isPending || remove.isPending}
      error={put.error ?? remove.error}
      onSave={(picture) => put.mutate({ params, body: { ...picture, ...seen } }, { onSuccess: onDone })}
      onRemove={now?.image ? () => remove.mutate({ params, body: seen }, { onSuccess: onDone }) : undefined}
      onCancel={onDone}
    />
  );
}

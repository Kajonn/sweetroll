import { TriangleAlert } from "lucide-react";
import { Stack } from "../../design/Frame.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { ChoosePicture } from "./ChoosePicture.tsx";

const t = texts("otherPicture", {
  title: "Another picture",
  warning: "The scene starts anew",
  warningText: "Everything is under the fog again, and its tokens are gone.",
  use: "Use it",
});

/** Gives a scene another picture. Nothing that stood on the old one fits the new one. */
export default function OtherPicture({
  open,
  now,
  busy,
  error,
  onClose,
  onChoose,
}: {
  open: boolean;
  /** The picture that it has. */
  now: string;
  busy: boolean;
  error: unknown;
  onClose: () => void;
  onChoose: (fileId: string) => void;
}) {
  return (
    <Dialog title={t("title")} open={open} onClose={onClose}>
      {open && (
        <Stack>
          <Notice tone="warn" icon={TriangleAlert} title={t("warning")}>
            {t("warningText")}
          </Notice>
          <ChoosePicture action={t("use")} except={now} busy={busy} error={error} onChoose={onChoose} />
        </Stack>
      )}
    </Dialog>
  );
}

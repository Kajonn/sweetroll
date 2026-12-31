import { Eye } from "lucide-react";
import { Button } from "../../design/Button.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { texts } from "../../i18n/texts.ts";

const t = texts("revealAll", {
  title: "Reveal everything?",
  text: "Players see the whole map, and every token that is not only for GMs.",
  cancel: "Cancel",
  reveal: "Reveal",
});

/** What players have seen cannot be taken back. */
export default function RevealAll({
  open,
  busy,
  onClose,
  onReveal,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onReveal: () => void;
}) {
  return (
    <Dialog
      title={t("title")}
      open={open}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button look="primary" icon={Eye} busy={busy} onClick={onReveal}>
            {t("reveal")}
          </Button>
        </>
      }
    >
      <p>{t("text")}</p>
    </Dialog>
  );
}

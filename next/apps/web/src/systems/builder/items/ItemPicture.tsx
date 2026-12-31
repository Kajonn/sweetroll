import { ImagePlus } from "lucide-react";
import { useState } from "react";
import { address } from "../../../api/call.ts";
import { Button } from "../../../design/Button.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { Portrait } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import type { NewPicture } from "../../../pictures/PictureForm.tsx";
import { page, Part } from "../../../shell/pages.ts";
import type { Template } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";

const t = texts("itemPicture", {
  add: "Add a picture",
  change: "Change picture",
  title: "Picture of {name}",
});

/** Reads and shrinks pictures, so it comes when someone has one to give. */
const FORM = page(() => import("../../../pictures/PictureForm.tsx"));

/** The picture that every one of an item has, until a player gives their own. */
export function ItemPicture({ item }: { item: Template }) {
  const { id: systemId, setPicture } = useBuilder();
  const [open, setOpen] = useState(false);
  const [{ busy, error }, setState] = useState<{ busy: boolean; error?: unknown }>({ busy: false });
  const { id: templateId, label, image } = item;
  const params = { systemId, templateId, fileId: image?.fileId ?? "" };
  const src = image && address("/systems/{systemId}/templates/{templateId}/image/{fileId}/thumbnail", params);
  const close = () => {
    setOpen(false);
    setState({ busy: false });
  };
  const change = (picture: NewPicture | undefined) => {
    setState({ busy: true });
    void setPicture(templateId, picture).then(close, (error: unknown) => setState({ busy: false, error }));
  };
  return (
    <div className={styles.picture}>
      <Portrait name={label} src={src} description={image?.description} size="l" />
      <Button icon={ImagePlus} onClick={() => setOpen(true)}>
        {t(image ? "change" : "add")}
      </Button>
      <Dialog title={t("title", { name: label })} open={open} onClose={close}>
        {open && (
          <Part
            page={FORM}
            about={image?.description ?? label}
            busy={busy}
            error={error}
            onSave={change}
            onRemove={image && (() => change(undefined))}
            onCancel={close}
          />
        )}
      </Dialog>
    </div>
  );
}

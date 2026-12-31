import { type FormEvent, useState } from "react";
import { Button } from "../../design/Button.tsx";
import { CheckField, SelectField, TextField } from "../../design/Field.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { texts } from "../../i18n/texts.ts";
import { useFile } from "../../pictures/use-file.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useUpload } from "./ChoosePicture.tsx";
import styles from "./scenes.module.css";
import { pictureAddress, usePictures } from "./scenes.ts";
import type { NewToken } from "./tokens.ts";

const t = texts("tokenForm", {
  title: "Add a token",
  name: "Name",
  nameHint: "Players read it on the display.",
  needsName: "Give it a name.",
  gms: "Only GMs see it",
  gmsHint: "Otherwise players see it where the fog is gone.",
  picture: "Picture",
  none: "None: the first letters of its name",
  new: "A new one from this device",
  file: "Picture from this device",
  missing: "Choose a picture.",
  unreadable: "This file is not a picture that this browser can read. Choose another.",
  next: "Choose the place",
  cancel: "Cancel",
});

const LONGEST = 256;
const NONE = "";
const NEW = "new";

/** What a new token is, before it gets a place on the map. */
export default function TokenForm({
  open,
  onClose,
  onReady,
}: {
  open: boolean;
  onClose: () => void;
  onReady: (token: Omit<NewToken, "size">) => void;
}) {
  return (
    <Dialog title={t("title")} open={open} onClose={onClose}>
      {open && <Form onClose={onClose} onReady={onReady} />}
    </Dialog>
  );
}

function Form({
  onClose,
  onReady,
}: {
  onClose: () => void;
  onReady: (token: Omit<NewToken, "size">) => void;
}) {
  const { campaignId, connected } = useCampaign();
  const { data: pictures } = usePictures();
  const [label, setLabel] = useState("");
  const [hidden, setHidden] = useState(false);
  const [picked, setPicked] = useState(NONE);
  const file = useFile();
  const upload = useUpload();
  const [asked, setAsked] = useState(false);
  const isNew = picked === NEW;
  const said = label.trim();
  const preview = isNew ? file.preview : picked !== NONE && pictureAddress(campaignId, picked, "small");

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setAsked(true);
    if (upload.busy || said === "" || (isNew && file.picture === undefined)) return;
    const uploaded = isNew && file.picture && (await upload.send(file.picture, file.name || said));
    if (isNew && !uploaded) return;
    const imageFileId = isNew ? (uploaded as string) : picked === NONE ? null : picked;
    onReady({ label: said, visible: !hidden, imageFileId });
  };
  return (
    <form className={styles.form} onSubmit={(event) => void save(event)} noValidate>
      {upload.error && <Problem error={upload.error} />}
      <TextField
        label={t("name")}
        hint={t("nameHint")}
        error={asked && said === "" ? t("needsName") : undefined}
        value={label}
        maxLength={LONGEST}
        data-first
        onChange={(event) => setLabel(event.target.value)}
      />
      <CheckField
        label={t("gms")}
        hint={t("gmsHint")}
        checked={hidden}
        onChange={(event) => setHidden(event.target.checked)}
      />
      <SelectField label={t("picture")} value={picked} onChange={(event) => setPicked(event.target.value)}>
        <option value={NONE}>{t("none")}</option>
        <option value={NEW}>{t("new")}</option>
        {pictures?.map(({ fileId, name }) => (
          <option key={fileId} value={fileId}>
            {name}
          </option>
        ))}
      </SelectField>
      {isNew && (
        <TextField
          label={t("file")}
          error={file.unreadable ? t("unreadable") : asked && !file.picture ? t("missing") : undefined}
          type="file"
          accept="image/*"
          disabled={upload.busy}
          onChange={(event) => void file.choose(event.target.files?.[0])}
        />
      )}
      {preview && <img className={styles.face} src={preview} alt="" />}
      <div className={styles.end}>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button look="primary" submit busy={upload.busy} disabled={!connected}>
          {t("next")}
        </Button>
      </div>
    </form>
  );
}

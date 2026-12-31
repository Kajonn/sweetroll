import { ImageOff, Upload } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "../design/Button.tsx";
import { TextField } from "../design/Field.tsx";
import { Group } from "../design/Frame.tsx";
import { texts } from "../i18n/texts.ts";
import { Problem } from "../shell/Problem.tsx";
import styles from "./pictures.module.css";
import { base64Of, type Prepared } from "./prepare.ts";
import { useFile } from "./use-file.ts";

const t = texts("pictureForm", {
  file: "Picture from this device",
  fileHint: "A photo or drawing. One that is too large is made smaller first.",
  unreadable: "This file is not a picture that this browser can read. Choose another.",
  missing: "Choose a picture.",
  description: "What the picture shows",
  descriptionHint: "Read aloud to people who cannot see it.",
  undescribed: "Say what the picture shows.",
  save: "Save",
  cancel: "Cancel",
  remove: "Remove the picture",
});

const LONGEST = 500;

export type NewPicture = {
  readonly description: string;
  readonly contentType: Prepared["contentType"];
  readonly dataBase64: string;
};

/** Chooses a picture from the device and says what it shows, or takes the present one away. */
export default function PictureForm({
  about,
  busy,
  error,
  onSave,
  onRemove,
  onCancel,
}: {
  /** What a new picture most likely shows. */
  about: string;
  busy: boolean;
  error: unknown;
  onSave: (picture: NewPicture) => void;
  onRemove?: (() => void) | undefined;
  onCancel: () => void;
}) {
  const { picture, preview, unreadable, choose } = useFile();
  const [description, setDescription] = useState(about);
  const [wrong, setWrong] = useState<{ file?: string; description?: string }>({});

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const said = description.trim();
    const faults = {
      ...(picture === undefined && { file: t("missing") }),
      ...(said === "" && { description: t("undescribed") }),
    };
    setWrong(faults);
    if (picture === undefined || said === "") return;
    const { blob, contentType } = picture;
    onSave({ description: said, contentType, dataBase64: await base64Of(blob) });
  };
  return (
    <form className={styles.form} onSubmit={(event) => void save(event)} noValidate>
      {error != null && <Problem error={error} />}
      {preview && <img className={styles.preview} src={preview} alt={t("description")} />}
      <TextField
        label={t("file")}
        hint={t("fileHint")}
        error={unreadable ? t("unreadable") : wrong.file}
        type="file"
        accept="image/*"
        disabled={busy}
        onChange={(event) => {
          setWrong({});
          void choose(event.target.files?.[0]);
        }}
      />
      <TextField
        label={t("description")}
        hint={t("descriptionHint")}
        error={wrong.description}
        value={description}
        maxLength={LONGEST}
        disabled={busy}
        onChange={(event) => setDescription(event.target.value)}
      />
      <Group>
        {onRemove && (
          <Button icon={ImageOff} look="quiet" disabled={busy} onClick={onRemove}>
            {t("remove")}
          </Button>
        )}
        <Button onClick={onCancel}>{t("cancel")}</Button>
        <Button look="primary" icon={Upload} submit busy={busy}>
          {t("save")}
        </Button>
      </Group>
    </form>
  );
}

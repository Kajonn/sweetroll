import { ImagePlus, Pencil, ZoomIn } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useChange } from "../../api/change.ts";
import { Button } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Portrait, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import PictureForm, { type NewPicture } from "../../pictures/PictureForm.tsx";
import pictures from "../../pictures/pictures.module.css";
import { pictureAddress, useThumbnail } from "../../pictures/pictures.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useSheet } from "../sheet/SheetContext.ts";
import { useShown } from "./changes.ts";
import styles from "./manage.module.css";

const t = texts("nameAndPicture", {
  title: "Name and picture",
  rename: "Rename",
  renameTitle: "Rename {name}",
  name: "Name",
  unnamed: "Give it a name.",
  save: "Save",
  add: "Add a picture",
  change: "Change picture",
  look: "Look at it",
  picture: "Picture of {name}",
});
const LONGEST_NAME = 120;

export function NameAndPicture() {
  const { characterId, play, ready, connected } = useSheet();
  const { character, portrait, playable } = play;
  const [open, setOpen] = useState<"name" | "picture" | "look">();
  const src = useThumbnail(characterId, { fileId: portrait.portrait?.fileId });
  const close = () => setOpen(undefined);
  const { name } = character;
  return (
    <Section title={t("title")}>
      <div className={styles.identity}>
        <Portrait name={name} src={src} description={portrait.portrait?.description} size="l" />
        <Group>
          {playable && (
            <Button icon={ImagePlus} disabled={!ready} onClick={() => setOpen("picture")}>
              {t(portrait.portrait ? "change" : "add")}
            </Button>
          )}
          {portrait.portrait && (
            <Button icon={ZoomIn} disabled={!connected} onClick={() => setOpen("look")}>
              {t("look")}
            </Button>
          )}
          <Button icon={Pencil} disabled={!ready} onClick={() => setOpen("name")}>
            {t("rename")}
          </Button>
        </Group>
      </div>
      <Dialog title={t("renameTitle", { name })} open={open === "name"} onClose={close}>
        <Rename onDone={close} />
      </Dialog>
      <Dialog title={t("picture", { name })} open={open === "picture"} onClose={close}>
        <ChangePortrait onDone={close} />
      </Dialog>
      <Dialog title={t("picture", { name })} open={open === "look"} onClose={close}>
        {portrait.portrait && (
          <img
            className={pictures.whole}
            src={pictureAddress({ characterId, fileId: portrait.portrait.fileId }, "whole")}
            alt={portrait.portrait.description}
          />
        )}
      </Dialog>
    </Section>
  );
}

function Rename({ onDone }: { onDone: () => void }) {
  const { characterId, play } = useSheet();
  const { name, revision: expectedRevision } = play.character;
  const [text, setText] = useState(name);
  const [wrong, setWrong] = useState(false);
  const form = useId();
  const rename = useChange("PATCH /characters/{characterId}", useShown());
  const save = (event: FormEvent) => {
    event.preventDefault();
    const wanted = text.trim();
    setWrong(wanted === "");
    if (wanted === name) return onDone();
    if (wanted === "" || rename.isPending) return;
    rename.mutate(
      { params: { characterId }, body: { command: "rename", name: wanted, expectedRevision } },
      { onSuccess: onDone },
    );
  };
  return (
    <form id={form} className={styles.form} onSubmit={save} noValidate>
      {rename.error && <Problem error={rename.error} />}
      <TextField
        label={t("name")}
        value={text}
        maxLength={LONGEST_NAME}
        error={wrong ? t("unnamed") : undefined}
        autoComplete="off"
        data-first
        onChange={(event) => setText(event.target.value)}
      />
      <Group>
        <Button look="primary" submit busy={rename.isPending}>
          {t("save")}
        </Button>
      </Group>
    </form>
  );
}

function ChangePortrait({ onDone }: { onDone: () => void }) {
  const { characterId, play } = useSheet();
  const { character, portrait } = play;
  const put = useChange("PUT /characters/{characterId}/portrait", useShown({ upload: true }));
  const remove = useChange("DELETE /characters/{characterId}/portrait", useShown());
  const params = { characterId };
  const seen = {
    expectedCharacterRevision: character.revision,
    expectedPortraitRevision: portrait.revision,
  };
  return (
    <PictureForm
      about={portrait.portrait?.description ?? character.name}
      busy={put.isPending || remove.isPending}
      error={put.error ?? remove.error}
      onSave={(picture: NewPicture) =>
        put.mutate({ params, body: { ...picture, ...seen } }, { onSuccess: onDone })
      }
      onRemove={
        portrait.portrait ? () => remove.mutate({ params, body: seen }, { onSuccess: onDone }) : undefined
      }
      onCancel={onDone}
    />
  );
}

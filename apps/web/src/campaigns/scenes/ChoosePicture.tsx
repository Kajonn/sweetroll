import { Upload } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { UPLOAD_MS, useChange } from "../../api/change.ts";
import { Button } from "../../design/Button.tsx";
import { TextField } from "../../design/Field.tsx";
import { Group, Stack } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { base64Of, type Prepared } from "../../pictures/prepare.ts";
import { useFile } from "../../pictures/use-file.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import styles from "./scenes.module.css";
import { usePictures } from "./scenes.ts";
import { Thumb } from "./Thumb.tsx";

const t = texts("choosePicture", {
  fromDevice: "From this device",
  file: "Picture",
  fileHint: "A map, a drawing or a photo. One that is too large is made smaller first.",
  unreadable: "This file is not a picture that this browser can read. Choose another.",
  missing: "Choose a picture.",
  name: "Name",
  nameHint: "Players do not see it.",
  needsName: "Give it a name.",
  there: "Pictures of the campaign",
  size: "{width} × {height}",
  use: "Use",
  useOf: "Use “{name}”",
});

const LONGEST = 256;

/** Brings a picture into the campaign. One that got there already is not sent once more. */
export function useUpload() {
  const { campaignId } = useCampaign();
  const sent = useRef<{ picture: Prepared; name: string; fileId: string }>(undefined);
  const upload = useChange("POST /campaigns/{campaignId}/images", {
    touches: [campaignKey(campaignId, "images")],
    timeoutMs: UPLOAD_MS,
  });
  return {
    busy: upload.isPending,
    error: upload.error,
    /** The new picture, or nothing when it did not get there. */
    async send(picture: Prepared, name: string): Promise<string | undefined> {
      if (sent.current?.picture === picture && sent.current.name === name) return sent.current.fileId;
      const { blob, contentType } = picture;
      const body = { name, contentType, dataBase64: await base64Of(blob) };
      const answer = await upload.mutateAsync({ params: { campaignId }, body }).catch(() => undefined);
      if (answer) sent.current = { picture, name, fileId: answer.fileId };
      return answer?.fileId;
    },
  };
}

/** Chooses a picture for a scene: one that the campaign has, or a new one from this device. */
export function ChoosePicture({
  action,
  except,
  busy,
  error,
  onChoose,
}: {
  /** What happens with a new one, on its button. */
  action: string;
  /** The one that is there now. */
  except?: string;
  busy: boolean;
  error: unknown;
  onChoose: (fileId: string) => void;
}) {
  const { campaignId, connected } = useCampaign();
  const { data: pictures, error: unread, refetch } = usePictures();
  const { picture, name: fileName, preview, unreadable, choose } = useFile();
  const upload = useUpload();
  const [typed, setTyped] = useState<string>();
  const [asked, setAsked] = useState(false);
  const name = typed ?? fileName ?? "";
  const sending = busy || upload.busy;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setAsked(true);
    const said = name.trim();
    if (sending || picture === undefined || said === "") return;
    const fileId = await upload.send(picture, said);
    if (fileId !== undefined) onChoose(fileId);
  };
  const others = pictures?.filter(({ fileId }) => fileId !== except) ?? [];
  return (
    <Stack>
      {error != null && <Problem error={error} />}
      {upload.error && <Problem error={upload.error} />}
      <Section title={t("fromDevice")}>
        <form className={styles.form} onSubmit={(event) => void save(event)} noValidate>
          {preview && <img className={styles.preview} src={preview} alt={name} />}
          <TextField
            label={t("file")}
            hint={t("fileHint")}
            error={unreadable ? t("unreadable") : asked && !picture ? t("missing") : undefined}
            type="file"
            accept="image/*"
            disabled={sending}
            onChange={(event) => {
              setAsked(false);
              void choose(event.target.files?.[0]);
            }}
          />
          <TextField
            label={t("name")}
            hint={t("nameHint")}
            error={asked && name.trim() === "" ? t("needsName") : undefined}
            value={name}
            maxLength={LONGEST}
            disabled={sending}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Group>
            <Button look="primary" icon={Upload} submit busy={sending} disabled={!connected}>
              {action}
            </Button>
          </Group>
        </form>
      </Section>
      {unread && !pictures && <Problem error={unread} onRetry={() => void refetch()} />}
      {!pictures && !unread && <Loading />}
      {others.length > 0 && (
        <Section title={t("there")}>
          <List label={t("there")}>
            {others.map(({ fileId, name, width, height }) => (
              <Row
                key={fileId}
                title={name}
                detail={t("size", { width, height })}
                before={<Thumb campaignId={campaignId} fileId={fileId} />}
                after={
                  <Button
                    aria-label={t("useOf", { name })}
                    disabled={!connected || sending}
                    onClick={() => onChoose(fileId)}
                  >
                    {t("use")}
                  </Button>
                }
              />
            ))}
          </List>
        </Section>
      )}
    </Stack>
  );
}

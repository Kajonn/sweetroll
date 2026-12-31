import type { Campaign } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Download } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ApiError } from "../../api/call.ts";
import { useChange } from "../../api/change.ts";
import { saveFile } from "../../api/save-file.ts";
import { Button } from "../../design/Button.tsx";
import { LongTextField, TextField } from "../../design/Field.tsx";
import { Columns, Group } from "../../design/Frame.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Notice, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { useUnsaved } from "../../shell/unsaved.ts";
import { Below } from "../Below.tsx";
import { useCampaign } from "../CampaignContext.ts";
import { useCampaignChange } from "../change.ts";
import { CAMPAIGNS } from "../data.ts";

const t = texts("campaignSettings", {
  title: "Settings",
  about: "Name and description",
  name: "Name",
  needsName: "Give it a name.",
  description: "Description",
  descriptionHint: "Everyone in the campaign can read it.",
  save: "Save",
  saved: "Saved",
  changed: "Someone changed this while you wrote",
  changedText: "It is called “{title}” now, and it says this:",
  changedEmpty: "It is called “{title}” now, without a description.",
  theirs: "Go on with theirs",
  mine: "Keep what I wrote",
  whole: "This campaign",
  exportText: "The records of the campaign as a file. Private notes and rolls of others are left out.",
  export: "Export",
  archive: "Archive",
  archiveSure: "Archive {title}?",
  archiveText:
    "Everyone can still read an archived campaign and leave it, but nothing in it can be played or changed. You can recover it here at any time.",
  keep: "Keep it",
  recover: "Recover",
});

/** What a campaign is called, and what is done with it as a whole. */
export default function Settings() {
  return (
    <Below title={t("title")}>
      <Columns main={<About />} side={<Whole />} />
    </Below>
  );
}

type Text = Pick<Campaign, "title" | "description">;
/** What someone writes, and what was there when they began. */
type Writing = { readonly text: Text; readonly from: Text };

const isSame = (one: Text, other: Text) =>
  one.title.trim() === other.title && one.description.trim() === other.description;

function About() {
  const { campaignId, overview, open, connected } = useCampaign();
  const client = useQueryClient();
  const { title, description } = overview.campaign;
  const now: Text = { title, description };
  const [unsaved, setUnsaved] = useUnsaved<Writing>(["settings", campaignId]);
  const [unnamed, setUnnamed] = useState(false);
  const { text, from } = unsaved ?? { text: now, from: now };
  const save = useCampaignChange("PATCH /campaigns/{campaignId}", {
    onDone: () => {
      setUnsaved(undefined);
      void client.invalidateQueries({ queryKey: CAMPAIGNS });
    },
    renew: async (change, { campaign }) => {
      // Another change of the campaign is no reason to ask. Another text is.
      if (isSame(campaign, from)) return change;
      throw new ApiError("conflict", t("changed"), 409);
    },
  });
  const write = (next: Writing) => {
    setUnsaved(isSame(next.text, next.from) ? undefined : next);
    setUnnamed(false);
    if (!save.isIdle) save.reset();
  };
  const change = (part: Partial<Text>) => write({ from, text: { ...text, ...part } });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (text.title.trim() === "") {
      event.currentTarget.querySelector("input")?.focus();
      return setUnnamed(true);
    }
    save.mutate({ body: { title: text.title.trim(), description: text.description.trim() } });
  };
  const isChanged = !save.isPending && !isSame(now, from);
  return (
    <form onSubmit={submit}>
      <Section title={t("about")}>
        {isChanged && (
          <Notice tone="warn" urgent title={t("changed")}>
            <p>{t(description === "" ? "changedEmpty" : "changedText", { title })}</p>
            <p>{description}</p>
            <Group>
              <Button onClick={() => write({ from: now, text: now })}>{t("theirs")}</Button>
              <Button onClick={() => write({ from: now, text })}>{t("mine")}</Button>
            </Group>
          </Notice>
        )}
        <TextField
          label={t("name")}
          value={text.title}
          maxLength={200}
          autoComplete="off"
          disabled={!open}
          error={unnamed ? t("needsName") : undefined}
          onChange={(event) => change({ title: event.target.value })}
        />
        <LongTextField
          label={t("description")}
          hint={t("descriptionHint")}
          value={text.description}
          rows={5}
          maxLength={10_000}
          disabled={!open}
          onChange={(event) => change({ description: event.target.value })}
        />
        {save.error && !isChanged && <Problem error={save.error} />}
        {save.isSuccess && <Notice tone="ok" title={t("saved")} />}
        {open && (
          <Group>
            <Button
              look="primary"
              submit
              disabled={!connected || isChanged || unsaved === undefined}
              busy={save.isPending}
            >
              {t("save")}
            </Button>
          </Group>
        )}
      </Section>
    </form>
  );
}

function Whole() {
  const { campaignId, overview, open, connected } = useCampaign();
  const { title } = overview.campaign;
  const [asked, setAsked] = useState(false);
  const archive = useCampaignChange("POST /campaigns/{campaignId}/archive");
  const recover = useCampaignChange("POST /campaigns/{campaignId}/recover");
  const exported = useChange("POST /campaigns/{campaignId}/exports", {
    onDone: (records) => saveFile(records, title),
  });
  const error = archive.error ?? recover.error ?? exported.error;
  return (
    <Section title={t("whole")}>
      {error && <Problem error={error} />}
      <p>{t("exportText")}</p>
      <Group>
        <Button
          icon={Download}
          busy={exported.isPending}
          disabled={!connected}
          onClick={() => exported.mutate({ params: { campaignId } })}
        >
          {t("export")}
        </Button>
        {open ? (
          <Button
            look="danger"
            icon={Archive}
            busy={archive.isPending}
            disabled={!connected}
            onClick={() => setAsked(true)}
          >
            {t("archive")}
          </Button>
        ) : (
          <Button
            look="primary"
            icon={ArchiveRestore}
            busy={recover.isPending}
            disabled={!connected}
            onClick={() => recover.mutate({})}
          >
            {t("recover")}
          </Button>
        )}
      </Group>
      <Dialog
        title={t("archiveSure", { title })}
        open={asked}
        onClose={() => setAsked(false)}
        actions={
          <>
            <Button onClick={() => setAsked(false)}>{t("keep")}</Button>
            <Button
              look="danger"
              onClick={() => {
                setAsked(false);
                archive.mutate({});
              }}
            >
              {t("archive")}
            </Button>
          </>
        }
      >
        <p>{t("archiveText")}</p>
      </Dialog>
    </Section>
  );
}

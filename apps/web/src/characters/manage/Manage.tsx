import { Archive, ArchiveRestore, Copy, Download } from "lucide-react";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { Columns, Group } from "../../design/Frame.tsx";
import { List, Row } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Notice, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { LIBRARY } from "../library.ts";
import { CompletionFields } from "../sheet/Play.tsx";
import { useSheet } from "../sheet/SheetContext.ts";
import { useShown } from "./changes.ts";
import { NameAndPicture } from "./NameAndPicture.tsx";
import { RulesRows } from "./RulesRows.tsx";
import { saveFile } from "../../api/save-file.ts";

const t = texts("manage", {
  completion: "Values that are not on the sheet",
  history: "History",
  activity: "Activity",
  activityText: "Every change and roll",
  campaign: "The campaign {name} is in",
  character: "This character",
  duplicate: "Duplicate",
  duplicated: "{name} has a copy",
  openCopy: "Open the copy",
  export: "Export",
  archive: "Archive",
  archiveSure: "Archive {name}?",
  archiveText: "An archived character can be read, but not played. You can recover it here at any time.",
  keep: "Keep it",
  recover: "Recover",
});

export function Manage() {
  const { characterId, play } = useSheet();
  const { character, campaignName, view } = play;
  return (
    <Columns
      main={
        <>
          <NameAndPicture />
          <RulesRows />
          {(view.completionFields ?? []).length > 0 && <CompletionFields title={t("completion")} />}
        </>
      }
      side={
        <>
          <Section title={t("history")}>
            <List label={t("history")}>
              <Row
                title={t("activity")}
                detail={t("activityText")}
                open={linkTo(`/characters/${characterId}/activity`)}
              />
              {character.campaign && (
                <Row
                  title={campaignName}
                  detail={t("campaign", { name: character.name })}
                  open={linkTo(`/campaigns/${character.campaign.campaignId}`)}
                />
              )}
            </List>
          </Section>
          <ThisCharacter />
        </>
      }
    />
  );
}

/** What is done with the character as a whole. */
function ThisCharacter() {
  const { characterId, play, ready } = useSheet();
  const { rights, character } = play;
  const { name, lifecycle, revision: expectedRevision } = character;
  const active = lifecycle === "active";
  const params = { characterId };
  const [asked, setAsked] = useState(false);
  const lifecycleChange = useChange("PATCH /characters/{characterId}", useShown());
  const duplicate = useChange("POST /characters/{characterId}/duplicate", { touches: [LIBRARY] });
  const exported = useExport();
  if (!rights.manage && !play.playable) return null;
  const move = (command: "archive" | "recover") => {
    setAsked(false);
    lifecycleChange.mutate({ params, body: { command, expectedRevision } });
  };
  const error = lifecycleChange.error ?? duplicate.error ?? exported.error;
  return (
    <Section title={t("character")}>
      {error && <Problem error={error} />}
      {duplicate.data && (
        <Notice
          tone="ok"
          title={t("duplicated", { name })}
          action={<LinkButton to={`/characters/${duplicate.data.characterId}`}>{t("openCopy")}</LinkButton>}
        />
      )}
      <Group>
        {rights.own && active && (
          <Button
            icon={Copy}
            busy={duplicate.isPending}
            disabled={!ready}
            onClick={() => duplicate.mutate({ params })}
          >
            {t("duplicate")}
          </Button>
        )}
        <Button
          icon={Download}
          busy={exported.isPending}
          disabled={!ready}
          onClick={() => exported.mutate({ characterId, name })}
        >
          {t("export")}
        </Button>
        {rights.manage &&
          (active ? (
            <Button
              look="danger"
              icon={Archive}
              busy={lifecycleChange.isPending}
              disabled={!ready}
              onClick={() => setAsked(true)}
            >
              {t("archive")}
            </Button>
          ) : (
            <Button
              look="primary"
              icon={ArchiveRestore}
              busy={lifecycleChange.isPending}
              disabled={!ready}
              onClick={() => move("recover")}
            >
              {t("recover")}
            </Button>
          ))}
      </Group>
      <Dialog
        title={t("archiveSure", { name })}
        open={asked}
        onClose={() => setAsked(false)}
        actions={
          <>
            <Button onClick={() => setAsked(false)}>{t("keep")}</Button>
            <Button look="danger" onClick={() => move("archive")}>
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

function useExport() {
  const call = useCall();
  return useMutation({
    mutationFn: async ({ characterId, name }: { characterId: string; name: string }) => {
      const input = { params: { characterId } };
      saveFile(await call("POST /characters/{characterId}/exports", input), name);
    },
  });
}

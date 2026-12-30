import type { Workspace } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading, Screen } from "../../shell/Screen.tsx";
import { useSystemActions } from "../actions.tsx";
import { RULES_TO_CHOOSE, SYSTEMS, systemKey, useWorkspace } from "../data.ts";
import type { SystemDocument } from "../document/types.ts";
import { SamplePlayer } from "../preview/player.ts";
import type { Builder } from "./BuilderContext.ts";
import { findingsOf } from "./places.ts";
import { Shell } from "./Shell.tsx";
import { useDraft } from "./use-draft.ts";
import { useSetPicture } from "./use-pictures.ts";

const t = texts("systemBuilder", {
  title: "System",
  gone: "This system is not here",
  goneText: "It was deleted, or it belongs to someone else.",
  back: "Go to your systems",
  archived: "This system is archived",
  archivedText: "Nobody can make characters on it, and nothing new is published.",
  recover: "Recover",
});

const SAVE_MS = 60_000;

/** The screen on which someone makes a system. */
export default function SystemBuilder() {
  const { systemId = "" } = useParams<{ systemId: string }>();
  return <Open key={systemId} systemId={systemId} />;
}

function Open({ systemId }: { systemId: string }) {
  const { data, error, refetch, isFetchedAfterMount } = useWorkspace(systemId);
  const call = useCall();
  const client = useQueryClient();
  const save = useCallback(
    async (document: SystemDocument, meta: { expectedRevision: number; idempotencyKey: string }) => {
      const input = { params: { systemId }, body: { document, ...meta } };
      const saved = await call("PUT /systems/{systemId}/draft", input, { timeoutMs: SAVE_MS });
      client.setQueryData(systemKey(systemId), saved);
      // It may have another name now.
      void client.invalidateQueries({ queryKey: SYSTEMS });
      return { revision: saved.draft?.revision ?? meta.expectedRevision };
    },
    [call, client, systemId],
  );
  const opened = useDraft(systemId, isFetchedAfterMount ? (data?.draft ?? undefined) : undefined, save);
  if (data && opened) return <Opened workspace={data} opened={opened} />;
  if (!error) return <Loading />;
  return (
    <Screen title={t("title")}>
      {(error as { code?: string }).code === "not_found" ? (
        <Empty title={t("gone")} action={linkTo("/systems")(t("back"))}>
          {t("goneText")}
        </Empty>
      ) : (
        <Problem error={error} onRetry={() => void refetch()} />
      )}
    </Screen>
  );
}

function Opened({
  workspace,
  opened: [state, draft],
}: {
  workspace: Workspace;
  opened: NonNullable<ReturnType<typeof useDraft<SystemDocument>>>;
}) {
  const { system, versions, assessment } = workspace;
  const { systemId, lifecycle } = system;
  const [, navigate] = useLocation();
  const call = useCall();
  const client = useQueryClient();
  const actions = useSystemActions({ onDeleted: () => navigate("/systems") });
  const publish = useChange("POST /systems/{systemId}/publish", {
    touches: [systemKey(systemId), SYSTEMS, RULES_TO_CHOOSE],
  });
  const [player] = useState(
    () => new SamplePlayer((body) => call("POST /systems/{systemId}/sample", { params: { systemId }, body })),
  );
  const saved = workspace.draft?.document;
  const findings = useMemo(
    () => (saved ? findingsOf(saved, assessment.diagnostics) : []),
    [saved, assessment],
  );
  const { document } = state;
  const shownBy = useMemo(() => systemKey(systemId), [systemId]);
  const setPicture = useSetPicture(systemId, draft, shownBy);
  const builder: Builder = useMemo(
    () => ({
      id: systemId,
      home: `/systems/${systemId}`,
      document,
      isExtension: false,
      findings,
      edit: (change, about) => draft.edit(change, about),
      setPicture,
    }),
    [systemId, document, findings, draft, setPicture],
  );
  const known = { ...system, name: document.metadata.name };
  return (
    <Shell
      builder={builder}
      state={state}
      draft={draft}
      latest={versions[0]?.semanticVersion}
      active={lifecycle === "active"}
      menu={actions.itemsFor(known)}
      notices={
        <>
          {lifecycle === "archived" && (
            <Notice
              tone="warn"
              title={t("archived")}
              action={
                <Button icon={ArchiveRestore} onClick={() => actions.recover(known)}>
                  {t("recover")}
                </Button>
              }
            >
              {t("archivedText")}
            </Notice>
          )}
          {actions.around}
        </>
      }
      preview={{
        player,
        id: systemId,
        document: saved ?? document,
        revision: state.revision,
        valid: assessment.valid,
      }}
      onPublish={async (request) => {
        await draft.flush();
        const { revision: expectedRevision } = draft.get();
        const { releaseNotes, ...rest } = request;
        return publish.mutateAsync({
          params: { systemId },
          body: { ...rest, expectedRevision, ...(releaseNotes !== "" && { releaseNotes }) },
        });
      }}
      onTakeTheirs={async () => {
        const theirs = await call("GET /systems/{systemId}", { params: { systemId } });
        client.setQueryData(systemKey(systemId), theirs);
        if (theirs.draft) draft.takeTheirs(theirs.draft);
      }}
    />
  );
}

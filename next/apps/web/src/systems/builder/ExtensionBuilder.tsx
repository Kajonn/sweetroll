import type { ExtensionWorkspace } from "@sweetroll/contracts";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, ArrowLeft, UserPlus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { Button } from "../../design/Button.tsx";
import { Empty, Notice } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import { IconLink, LinkButton, linkTo } from "../../shell/links.tsx";
import { Problem } from "../../shell/Problem.tsx";
import { Loading, Screen } from "../../shell/Screen.tsx";
import { useSystemActions } from "../actions.tsx";
import {
  extensionKey,
  extensionsKey,
  RULES_TO_CHOOSE,
  useExtension,
  useWorkspace,
  versionKey,
} from "../data.ts";
import { baseOf, type ExtensionDraft, withBase, withoutBase } from "../document/extension.ts";
import type { SystemDocument } from "../document/types.ts";
import { SamplePlayer } from "../preview/player.ts";
import type { Builder } from "./BuilderContext.ts";
import { findingsOf } from "./places.ts";
import { Shell } from "./Shell.tsx";
import { useDraft } from "./use-draft.ts";
import { useSetPicture } from "./use-pictures.ts";

const t = texts("extensionBuilder", {
  title: "Extension",
  gone: "This extension is not here",
  goneText: "It was deleted, or it belongs to someone else.",
  baseGone: "Its system is not here",
  baseGoneText: "An extension can be edited here when its system is yours too.",
  back: "Go to the extensions",
  of: "Extensions of {name}",
  archived: "This extension is archived",
  archivedText: "Nobody can add it to anything, and nothing new is published.",
  recover: "Recover",
  tryIt: "Make a character with it",
});

const SAVE_MS = 60_000;

/** The screen on which someone makes an extension of a system of theirs. */
export default function ExtensionBuilder() {
  const { systemId = "", extensionId = "" } = useParams<{ systemId: string; extensionId: string }>();
  return <Open key={extensionId} systemId={systemId} extensionId={extensionId} />;
}

const draftOf = ({ draft }: ExtensionWorkspace) =>
  draft
    ? { revision: draft.revision, document: { ...draft.document, baseVersionId: draft.baseVersionId } }
    : undefined;

function Open({ systemId, extensionId }: { systemId: string; extensionId: string }) {
  const { data, error, refetch, isFetchedAfterMount } = useExtension(extensionId);
  const system = useWorkspace(systemId);
  const call = useCall();
  const client = useQueryClient();
  const save = useCallback(
    async (
      { baseVersionId, ...document }: ExtensionDraft,
      meta: { expectedRevision: number; idempotencyKey: string },
    ) => {
      const input = { params: { extensionId }, body: { document, baseVersionId, ...meta } };
      const saved = await call("PUT /extensions/{extensionId}/draft", input, { timeoutMs: SAVE_MS });
      client.setQueryData(extensionKey(extensionId), saved);
      // It may have another name now.
      void client.invalidateQueries({ queryKey: extensionsKey(systemId) });
      return { revision: saved.draft?.revision ?? meta.expectedRevision };
    },
    [call, client, extensionId, systemId],
  );
  const known = useMemo(
    () => (isFetchedAfterMount && data ? draftOf(data) : undefined),
    [data, isFetchedAfterMount],
  );
  const opened = useDraft(extensionId, known, save);
  const versionId = opened?.[0].document.baseVersionId;
  const version = useQuery({
    queryKey: versionKey(versionId ?? ""),
    queryFn: ({ signal }) =>
      call("GET /system-versions/{versionId}", { params: { versionId: versionId ?? "" } }, { signal }),
    enabled: versionId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    placeholderData: keepPreviousData,
  });
  const read = version.data?.document;
  const base = useMemo(() => read && baseOf(read), [read]);
  if (data && opened && base && system.data) {
    const made = { systemId, name: system.data.system.name, versions: system.data.versions, base };
    return <Opened workspace={data} opened={opened} system={made} />;
  }
  const problem = error ?? system.error ?? version.error;
  if (!problem) return <Loading />;
  const isGone = (problem as { code?: string }).code === "not_found";
  const back = `/systems/${systemId}/extensions`;
  return (
    <Screen title={t("title")}>
      {isGone && error && (
        <Empty title={t("gone")} action={linkTo(back)(t("back"))}>
          {t("goneText")}
        </Empty>
      )}
      {isGone && !error && <Empty title={t("baseGone")}>{t("baseGoneText")}</Empty>}
      {!isGone && (
        <Problem
          error={problem}
          onRetry={() => void Promise.all([refetch(), system.refetch(), versionId && version.refetch()])}
        />
      )}
    </Screen>
  );
}

type Made = {
  readonly systemId: string;
  readonly name: string;
  readonly versions: readonly {
    versionId: string;
    semanticVersion: string;
    lifecycle: "published" | "deprecated";
  }[];
  readonly base: SystemDocument;
};

function Opened({
  workspace,
  opened: [state, draft],
  system: { systemId, name, versions, base },
}: {
  workspace: ExtensionWorkspace;
  opened: NonNullable<ReturnType<typeof useDraft<ExtensionDraft>>>;
  system: Made;
}) {
  const { extension, assessment } = workspace;
  const { extensionId, lifecycle, access } = extension;
  const [, navigate] = useLocation();
  const call = useCall();
  const client = useQueryClient();
  const list = `/systems/${systemId}/extensions`;
  const actions = useSystemActions({ extensionOf: systemId, onDeleted: () => navigate(list) });
  const publish = useChange("POST /extensions/{extensionId}/publish", {
    touches: [extensionKey(extensionId), extensionsKey(systemId), RULES_TO_CHOOSE, ["creation-options"]],
  });
  const [player] = useState(
    () =>
      new SamplePlayer((body) =>
        call("POST /extensions/{extensionId}/sample", { params: { extensionId }, body }),
      ),
  );
  const saved = useMemo(() => {
    const known = draftOf(workspace);
    return known && withBase(base, known.document);
  }, [workspace, base]);
  const findings = useMemo(() => {
    const warnings = assessment.warnings.map((one) => ({ ...one, severity: "warning" as const }));
    return saved ? findingsOf(saved, [...assessment.diagnostics, ...warnings]) : [];
  }, [saved, assessment]);
  const document = useMemo(() => withBase(base, state.document), [base, state.document]);
  const shownBy = useMemo(() => extensionKey(extensionId), [extensionId]);
  const setPicture = useSetPicture(extensionId, draft, shownBy);
  const { baseVersionId } = state.document;
  const builder: Builder = useMemo(
    () => ({
      id: extensionId,
      home: `/systems/${systemId}/extensions/${extensionId}`,
      document,
      extension: {
        base,
        versionId: baseVersionId,
        versions: versions.filter((one) => one.lifecycle === "published" || one.versionId === baseVersionId),
        makeFor: (versionId) => draft.edit((made) => ({ ...made, baseVersionId: versionId })),
      },
      findings,
      edit: (change, about) =>
        draft.edit((made) => {
          const before = withBase(base, made);
          const after = change(before);
          return after === before ? made : withoutBase(made, after);
        }, about),
      setPicture,
    }),
    [extensionId, systemId, document, base, baseVersionId, versions, findings, draft, setPicture],
  );
  const known = { systemId: extensionId, name: document.metadata.name, access, lifecycle };
  return (
    <Shell
      builder={builder}
      state={state}
      draft={draft}
      areas={["basics", "items"]}
      latest={workspace.versions[0]?.semanticVersion}
      active={lifecycle === "active"}
      before={<IconLink to={list} label={t("of", { name })} icon={ArrowLeft} />}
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
        id: extensionId,
        document: saved ?? document,
        base,
        revision: state.revision,
        valid: assessment.ok,
      }}
      next={() => (
        <LinkButton to={`/characters/new?version=${baseVersionId}`} look="primary" icon={UserPlus}>
          {t("tryIt")}
        </LinkButton>
      )}
      onPublish={async (request) => {
        await draft.flush();
        const { revision: expectedRevision } = draft.get();
        const { releaseNotes, ...rest } = request;
        return publish.mutateAsync({
          params: { extensionId },
          body: { ...rest, expectedRevision, ...(releaseNotes !== "" && { releaseNotes }) },
        });
      }}
      onTakeTheirs={async () => {
        const theirs = await call("GET /extensions/{extensionId}", { params: { extensionId } });
        client.setQueryData(extensionKey(extensionId), theirs);
        const known = draftOf(theirs);
        if (known) draft.takeTheirs(known);
      }}
    />
  );
}

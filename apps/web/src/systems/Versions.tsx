import type { Workspace } from "@sweetroll/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, Download, UserPlus } from "lucide-react";
import { useLocation, useParams } from "wouter";
import { useChange } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { saveFile } from "../api/save-file.ts";
import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { IconLink } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { SYSTEMS, systemKey, useWorkspace } from "./data.ts";
import { VersionList } from "./VersionList.tsx";

const t = texts("versions", {
  title: "Versions",
  back: "Back to {name}",
  systems: "Systems",
  none: "No version is published yet",
  noneText: "Publish the draft when it is ready to play with.",
  character: "Make a character on it",
  duplicate: "Duplicate as a new system",
  export: "Export",
});

/** What was published of a system, and what can be done with each version. */
export default function Versions() {
  const { systemId = "" } = useParams<{ systemId: string }>();
  const { data, error, refetch } = useWorkspace(systemId);
  return (
    <Screen
      title={t("title")}
      detail={data?.system.name}
      before={
        <IconLink
          to={`/systems/${systemId}`}
          label={t("back", { name: data?.system.name ?? t("systems") })}
          icon={ArrowLeft}
        />
      }
    >
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {!data && !error && <Loading />}
      {data && <Published workspace={data} />}
    </Screen>
  );
}

const EXPORT_MS = 120_000;

function Published({ workspace: { system, versions } }: { workspace: Workspace }) {
  const call = useCall();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const duplicate = useChange("POST /systems", {
    touches: [SYSTEMS],
    onDone: (made: Workspace) => {
      client.setQueryData(systemKey(made.system.systemId), made);
      navigate(`/systems/${made.system.systemId}`);
    },
  });
  const exported = useMutation({
    mutationFn: async ({ versionId, semanticVersion }: Workspace["versions"][number]) => {
      const input = { params: { versionId } };
      const file = await call("GET /system-versions/{versionId}/export", input, { timeoutMs: EXPORT_MS });
      saveFile(file, `${system.name} ${semanticVersion}`);
    },
  });
  const error = duplicate.error ?? exported.error;
  if (versions.length === 0) return <Empty title={t("none")}>{t("noneText")}</Empty>;
  return (
    <>
      {error && <Problem error={error} />}
      {(duplicate.isPending || exported.isPending) && <Loading />}
      <Section title={system.name}>
        <VersionList
          versions={versions}
          touches={[systemKey(system.systemId)]}
          itemsFor={(version) => {
            const { versionId, lifecycle } = version;
            return [
              ...(lifecycle === "published" && system.lifecycle === "active"
                ? [
                    {
                      label: t("character"),
                      icon: UserPlus,
                      onSelect: () => navigate(`/characters/new?version=${versionId}`),
                    },
                  ]
                : []),
              {
                label: t("duplicate"),
                icon: Copy,
                onSelect: () => duplicate.mutate({ body: { source: { kind: "clone", versionId } } }),
              },
              { label: t("export"), icon: Download, onSelect: () => exported.mutate(version) },
            ];
          }}
        />
      </Section>
    </>
  );
}

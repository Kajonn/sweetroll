import { ArrowLeft } from "lucide-react";
import { useParams } from "wouter";
import { Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { IconLink } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { extensionKey, extensionsKey, useExtension } from "./data.ts";
import { VersionList } from "./VersionList.tsx";

const t = texts("extensionVersions", {
  title: "Versions",
  back: "Back to {name}",
  extension: "the extension",
  none: "No version is published yet",
  noneText: "Publish the draft when it is ready to play with.",
});

/** What was published of an extension. */
export default function ExtensionVersions() {
  const { systemId = "", extensionId = "" } = useParams<{ systemId: string; extensionId: string }>();
  const { data, error, refetch } = useExtension(extensionId);
  const name = data?.extension.name;
  return (
    <Screen
      title={t("title")}
      detail={name}
      before={
        <IconLink
          to={`/systems/${systemId}/extensions/${extensionId}`}
          label={t("back", { name: name ?? t("extension") })}
          icon={ArrowLeft}
        />
      }
    >
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {!data && !error && <Loading />}
      {data?.versions.length === 0 && <Empty title={t("none")}>{t("noneText")}</Empty>}
      {data && data.versions.length > 0 && (
        <Section title={data.extension.name}>
          <VersionList
            versions={data.versions}
            touches={[extensionKey(extensionId), extensionsKey(systemId), ["creation-options"]]}
          />
        </Section>
      )}
    </Screen>
  );
}

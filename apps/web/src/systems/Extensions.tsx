import type { Workspace } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Blocks, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useChange } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { allPages } from "../api/pages.ts";
import { Button } from "../design/Button.tsx";
import { SelectField, TextField } from "../design/Field.tsx";
import { Stack } from "../design/Frame.tsx";
import { List, Row } from "../design/List.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { Badge, Empty, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { IconLink, linkTo } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { extensionsKey, useWorkspace } from "./data.ts";

const t = texts("extensions", {
  title: "Extensions",
  back: "Back to {name}",
  systems: "Systems",
  of: "Extensions of {name}",
  new: "Extension",
  none: "There are no extensions yet",
  noneText:
    "An extension adds items and abilities to a system without a new version of it. Characters and campaigns choose which ones they use.",
  needsVersion: "Publish a version of the system first. An extension is made for a version.",
  unpublished: "Not published",
  version: "Version {version}",
  shared: "By someone else",
  archived: "Archived",
  create: "New extension",
  name: "Name",
  needsName: "Give it a name.",
  madeFor: "Made for version",
  madeForHint: "Its formulas can use what this version has.",
  confirm: "Create",
});

/** The extensions of a system: one's own, and those that others share. */
export default function Extensions() {
  const { systemId = "" } = useParams<{ systemId: string }>();
  const workspace = useWorkspace(systemId);
  const [creating, setCreating] = useState(false);
  const { data, error, refetch } = workspace;
  const usable = data?.versions.filter(({ lifecycle }) => lifecycle === "published") ?? [];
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
      actions={
        usable.length > 0 && (
          <Button look="primary" icon={Plus} onClick={() => setCreating(true)}>
            {t("new")}
          </Button>
        )
      }
    >
      {error && <Problem error={error} onRetry={() => void refetch()} />}
      {!data && !error && <Loading />}
      {data && usable.length === 0 && <Empty title={t("needsVersion")} />}
      {data && <Made systemId={systemId} name={data.system.name} canMake={usable.length > 0} />}
      <Dialog title={t("create")} open={creating} onClose={() => setCreating(false)}>
        <NewExtension systemId={systemId} versions={usable} />
      </Dialog>
    </Screen>
  );
}

function Made({ systemId, name, canMake }: { systemId: string; name: string; canMake: boolean }) {
  const call = useCall();
  const { data, error, refetch } = useQuery({
    queryKey: extensionsKey(systemId),
    queryFn: ({ signal }) =>
      allPages(async (cursor) => {
        const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
        const input = { params: { systemId }, query };
        const page = await call("GET /systems/{systemId}/extensions", input, { signal });
        return { items: page.extensions, nextCursor: page.nextCursor };
      }),
    staleTime: 0,
  });
  if (error) return <Problem error={error} onRetry={() => void refetch()} />;
  if (data === undefined) return <Loading />;
  if (data.length === 0) return canMake ? <Empty title={t("none")}>{t("noneText")}</Empty> : null;
  return (
    <Section title={t("of", { name })}>
      <List label={t("of", { name })}>
        {data.map(({ extensionId, name, owned, latestVersion, lifecycle }) => (
          <Row
            key={extensionId}
            title={name}
            before={<Blocks size={20} aria-hidden />}
            detail={
              latestVersion ? t("version", { version: latestVersion.semanticVersion }) : t("unpublished")
            }
            mark={
              owned ? (
                lifecycle === "archived" && <Badge>{t("archived")}</Badge>
              ) : (
                <Badge>{t("shared")}</Badge>
              )
            }
            {...(owned && { open: linkTo(`/systems/${systemId}/extensions/${extensionId}`) })}
          />
        ))}
      </List>
    </Section>
  );
}

function NewExtension({ systemId, versions }: { systemId: string; versions: Workspace["versions"] }) {
  const [, navigate] = useLocation();
  const [name, setName] = useState("");
  const [baseVersionId, setBaseVersionId] = useState(versions[0]?.versionId ?? "");
  const [unnamed, setUnnamed] = useState(false);
  const create = useChange("POST /systems/{systemId}/extensions", {
    touches: [extensionsKey(systemId)],
    onDone: ({ extension }) => navigate(`/systems/${systemId}/extensions/${extension.extensionId}`),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "") return setUnnamed(true);
    create.mutate({ params: { systemId }, body: { name: name.trim(), baseVersionId } });
  };
  return (
    <form onSubmit={submit} noValidate>
      <Stack>
        <TextField
          label={t("name")}
          value={name}
          maxLength={120}
          autoComplete="off"
          data-first
          error={unnamed ? t("needsName") : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setUnnamed(false);
          }}
        />
        <SelectField
          label={t("madeFor")}
          hint={t("madeForHint")}
          value={baseVersionId}
          onChange={(event) => setBaseVersionId(event.target.value)}
        >
          {versions.map(({ versionId, semanticVersion }) => (
            <option key={versionId} value={versionId}>
              {semanticVersion}
            </option>
          ))}
        </SelectField>
        {create.error && <Problem error={create.error} />}
        <Button look="primary" submit busy={create.isPending}>
          {t("confirm")}
        </Button>
      </Stack>
    </form>
  );
}

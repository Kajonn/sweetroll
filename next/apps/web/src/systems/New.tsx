import type { Diagnostic, Workspace } from "@sweetroll/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useLocation } from "wouter";
import { ApiError } from "../api/call.ts";
import { useChange } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { TextField } from "../design/Field.tsx";
import { List, Row } from "../design/List.tsx";
import { Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { STARTERS, SYSTEMS, systemKey } from "./data.ts";

const t = texts("newSystem", {
  title: "New system",
  detail: "You can change everything afterwards.",
  empty: "Start with nothing",
  name: "Name",
  needsName: "Give it a name.",
  create: "Create",
  starters: "Start with a starter system",
  startersText: "You get a copy of your own.",
  file: "Start with a file",
  fileLabel: "Exported system",
  fileHint: "A file that Sweetroll made with Export. Its pictures are in it.",
  fileTooLarge: "This file is larger than 16 MB.",
  reading: "Making your system",
});

const MOST_BYTES = 16 * 1024 * 1024;
/** A file with pictures takes longer than a name. */
const UPLOAD_MS = 120_000;

/** Makes a system from nothing, from a starter system or from a file. */
export default function New() {
  const call = useCall();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [name, setName] = useState("");
  const [wrong, setWrong] = useState<{ name?: string; file?: string }>({});
  const starters = useQuery({
    queryKey: STARTERS,
    queryFn: ({ signal }) => call("GET /templates", {}, { signal }),
  });
  const create = useChange("POST /systems", {
    touches: [SYSTEMS],
    timeoutMs: UPLOAD_MS,
    onDone: (workspace: Workspace) => {
      client.setQueryData(systemKey(workspace.system.systemId), workspace);
      navigate(`/systems/${workspace.system.systemId}`, { replace: true });
    },
  });
  const startEmpty = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim() === "") {
      event.currentTarget.querySelector("input")?.focus();
      return setWrong({ name: t("needsName") });
    }
    create.mutate({ body: { name: name.trim() } });
  };
  const startFromFile = async (file: File | undefined) => {
    setWrong({});
    if (file === undefined) return;
    if (file.size > MOST_BYTES) return setWrong({ file: t("fileTooLarge") });
    create.mutate({ body: { source: { kind: "import", content: await file.text() } } });
  };
  return (
    <Screen title={t("title")} detail={t("detail")}>
      {create.error && <Refused error={create.error} />}
      {create.isPending && <p role="status">{t("reading")}</p>}
      <Section title={t("empty")}>
        <form onSubmit={startEmpty} noValidate>
          <TextField
            label={t("name")}
            value={name}
            maxLength={120}
            autoComplete="off"
            error={wrong.name}
            onChange={(event) => {
              setName(event.target.value);
              setWrong({});
            }}
          />
          <Button look="primary" wide submit busy={create.isPending}>
            {t("create")}
          </Button>
        </form>
      </Section>
      <Section title={t("starters")}>
        <p>{t("startersText")}</p>
        {starters.error && <Problem error={starters.error} onRetry={() => void starters.refetch()} />}
        {starters.isPending && <Loading />}
        <List label={t("starters")}>
          {starters.data?.templates.map(({ versionId, name }) => (
            <Row
              key={versionId}
              title={name}
              open={(content, look) => (
                <button
                  type="button"
                  className={look}
                  disabled={create.isPending}
                  onClick={() => create.mutate({ body: { source: { kind: "clone", versionId } } })}
                >
                  {content}
                </button>
              )}
            />
          ))}
        </List>
      </Section>
      <Section title={t("file")}>
        <TextField
          label={t("fileLabel")}
          hint={t("fileHint")}
          error={wrong.file}
          type="file"
          accept=".json,application/json"
          disabled={create.isPending}
          onChange={(event) => void startFromFile(event.target.files?.[0])}
        />
      </Section>
    </Screen>
  );
}

const MOST_FINDINGS = 10;

/** What is wrong with a file is more than one sentence. */
function Refused({ error }: { error: Error }) {
  const findings =
    error instanceof ApiError
      ? ((error.details as { diagnostics?: Diagnostic[] } | undefined)?.diagnostics ?? [])
      : [];
  return (
    <>
      <Problem error={error} />
      {findings.length > 0 && (
        <ul>
          {findings.slice(0, MOST_FINDINGS).map(({ path, message }) => (
            <li key={`${path} ${message}`}>
              {message} <code>{path}</code>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

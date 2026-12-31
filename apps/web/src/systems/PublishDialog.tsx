import type { Diagnostic } from "@sweetroll/contracts";
import { UserPlus } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { ApiError } from "../api/call.ts";
import { Button } from "../design/Button.tsx";
import { CheckField, LongTextField, SelectField, TextField } from "../design/Field.tsx";
import { Stack } from "../design/Frame.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { DebugOnly } from "../session/debug.tsx";
import { LinkButton } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { isVersionNumber, nextVersion, type Step } from "./publishing.ts";

const t = texts("publish", {
  title: "Publish {name}",
  text: "A version never changes. Characters stay on theirs until someone moves them to the new one.",
  first: "First version",
  patch: "A correction ({version})",
  minor: "Something new ({version})",
  major: "Breaks existing characters ({version})",
  other: "Another number",
  what: "What this version is",
  number: "Version number",
  wrongNumber: "Three numbers with dots between them, such as 1.4.0.",
  notes: "What is new",
  notesHint: "Read by people who move their characters to it.",
  breaking: "Characters on version {version} can lose something",
  acknowledge: "Publish it all the same, as {version}",
  publish: "Publish",
  published: "Version {version} is published",
  tryIt: "Make a character on it",
  done: "Done",
});

type Published = { readonly versionId: string; readonly semanticVersion: string; readonly checksum: string };
export type VersionRequest = {
  semanticVersion: string;
  releaseNotes: string;
  acknowledgeBreaking: boolean;
};

export type PublishProps = {
  name: string;
  latest: string | undefined;
  open: boolean;
  onPublish: (request: VersionRequest) => Promise<Published>;
  onClose: () => void;
  /** What someone can do with the new version. */
  next?: (versionId: string) => ReactNode;
};

/** Asks for the number and the news of the next version, and says what it would break. */
export default function PublishDialog(props: PublishProps) {
  const { name, open, onClose } = props;
  return (
    <Dialog title={t("title", { name })} open={open} onClose={onClose}>
      <Form {...props} />
    </Dialog>
  );
}

const breakingOf = (error: unknown): readonly Diagnostic[] => {
  if (!(error instanceof ApiError) || error.code !== "unprocessable") return [];
  return (error.details as { diagnostics?: Diagnostic[] } | undefined)?.diagnostics ?? [];
};

function Form({
  latest,
  onPublish,
  onClose,
  next = (versionId) => (
    <LinkButton to={`/characters/new?version=${versionId}`} look="primary" icon={UserPlus}>
      {t("tryIt")}
    </LinkButton>
  ),
}: PublishProps) {
  const [step, setStep] = useState<Step | "other">("minor");
  const [number, setNumber] = useState(() => nextVersion(latest, "minor"));
  const [notes, setNotes] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [published, setPublished] = useState<Published>();
  const breaking = breakingOf(error);

  const publish = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!isVersionNumber(number)) return setWrong(true);
    setBusy(true);
    try {
      setPublished(
        await onPublish({
          semanticVersion: number,
          releaseNotes: notes.trim(),
          acknowledgeBreaking: acknowledged,
        }),
      );
    } catch (refusal) {
      setError(refusal);
      setAcknowledged(false);
    } finally {
      setBusy(false);
    }
  };
  if (published) {
    return (
      <Stack>
        <Notice tone="ok" title={t("published", { version: published.semanticVersion })} />
        <DebugOnly>
          <p>
            <code>{published.versionId}</code> <code>{published.checksum}</code>
          </p>
        </DebugOnly>
        {next(published.versionId)}
        <Button onClick={onClose}>{t("done")}</Button>
      </Stack>
    );
  }
  return (
    <form onSubmit={(event) => void publish(event)} noValidate>
      <Stack>
        <p>{t("text")}</p>
        {breaking.length > 0 && latest ? (
          <>
            <Notice tone="warn" title={t("breaking", { version: latest })} urgent>
              <ul>
                {breaking.map(({ path, message }) => (
                  <li key={`${path} ${message}`}>{message}</li>
                ))}
              </ul>
            </Notice>
            <CheckField
              label={t("acknowledge", { version: nextVersion(latest, "major") })}
              checked={acknowledged}
              onChange={(event) => {
                setAcknowledged(event.target.checked);
                if (event.target.checked) {
                  setStep("major");
                  setNumber(nextVersion(latest, "major"));
                }
              }}
            />
          </>
        ) : (
          error !== undefined && <Problem error={error} />
        )}
        {latest !== undefined && (
          <SelectField
            label={t("what")}
            value={step}
            onChange={(event) => {
              const chosen = event.target.value as Step | "other";
              setStep(chosen);
              setWrong(false);
              if (chosen !== "other") setNumber(nextVersion(latest, chosen));
            }}
          >
            {(["patch", "minor", "major"] as const).map((one) => (
              <option key={one} value={one}>
                {t(one, { version: nextVersion(latest, one) })}
              </option>
            ))}
            <option value="other">{t("other")}</option>
          </SelectField>
        )}
        {(latest === undefined || step === "other") && (
          <TextField
            label={t("number")}
            value={number}
            maxLength={32}
            autoComplete="off"
            error={wrong ? t("wrongNumber") : undefined}
            onChange={(event) => {
              setNumber(event.target.value);
              setWrong(false);
            }}
          />
        )}
        <LongTextField
          label={t("notes")}
          hint={t("notesHint")}
          value={notes}
          maxLength={10_000}
          onChange={(event) => setNotes(event.target.value)}
        />
        <Button look="primary" submit busy={busy} disabled={breaking.length > 0 && !acknowledged}>
          {t("publish")}
        </Button>
      </Stack>
    </form>
  );
}

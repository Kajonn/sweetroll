import type { Scope } from "@sweetroll/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useCall } from "../api/client.ts";
import { Button, IconButton } from "../design/Button.tsx";
import { CheckField, Choices, SelectField, TextField } from "../design/Field.tsx";
import { Stack } from "../design/Frame.tsx";
import { List, Row } from "../design/List.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { Notice, Section } from "../design/Surface.tsx";
import { formatTime, texts } from "../i18n/texts.ts";
import { Problem } from "../shell/Problem.tsx";
import { Loading } from "../shell/Screen.tsx";

const t = texts("tokens", {
  title: "API tokens",
  none: "A token lets a program of yours use your account, with the rights that you give it.",
  create: "New token",
  label: "What it is for",
  days: { one: "{count} day", other: "{count} days" },
  expires: "Works for",
  expiresAt: "{rights}, until {date}",
  "characters:read": "Read characters",
  "characters:write": "Read and change characters",
  "systems:read": "Read systems",
  "systems:write": "Read and change systems",
  "campaigns:read": "Read campaigns",
  "campaigns:write": "Read and change campaigns",
  rights: "What it may do",
  needsName: "Say what it is for.",
  needsRight: "Choose at least one right.",
  secret: "Copy the token now",
  secretText: "It is shown only this once. Anyone who has it can do what it may do.",
  token: "Token",
  copy: "Copy",
  copied: "Copied",
  done: "Done",
  revoke: "Revoke {label}",
  revokeTitle: "Revoke “{label}”?",
  revokeText: "Programs that use it stop working at once.",
  confirmRevoke: "Revoke",
  keep: "Keep",
});

const SCOPES: readonly Scope[] = [
  "characters:read",
  "characters:write",
  "campaigns:read",
  "campaigns:write",
  "systems:read",
  "systems:write",
];
const DAYS = [7, 30, 90];
const KEY = ["tokens"];

/** Tokens for the API, where this server allows them. */
export function Tokens() {
  const call = useCall();
  const known = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => call("GET /personal-tokens", {}, { signal }),
  });
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<{ id: string; label: string }>();
  const refresh = useRefresh();
  const revoke = useMutation({
    mutationFn: (tokenId: string) => call("DELETE /personal-tokens/{tokenId}", { params: { tokenId } }),
    onSuccess: () => setRevoking(undefined),
    onSettled: refresh,
  });

  if (known.data !== undefined && !known.data.enabled) return null;
  return (
    <Section
      title={t("title")}
      aside={
        known.data && (
          <Button icon={Plus} onClick={() => setCreating(true)}>
            {t("create")}
          </Button>
        )
      }
    >
      {known.isPending && <Loading />}
      {known.isError && <Problem error={known.error} onRetry={() => void known.refetch()} />}
      {known.data?.tokens.length === 0 && <p>{t("none")}</p>}
      <List label={t("title")}>
        {known.data?.tokens.map(({ id, label, scopes, expiresAt }) => (
          <Row
            key={id}
            title={label}
            before={<KeyRound size={20} aria-hidden />}
            detail={t("expiresAt", {
              rights: scopes.map((scope) => t(scope)).join(", "),
              date: formatTime(expiresAt, { dateStyle: "medium" }),
            })}
            after={
              <IconButton
                icon={Trash2}
                label={t("revoke", { label })}
                onClick={() => setRevoking({ id, label })}
              />
            }
          />
        ))}
      </List>
      <Dialog title={t("create")} open={creating} onClose={() => setCreating(false)}>
        <NewToken onDone={() => setCreating(false)} />
      </Dialog>
      <Dialog
        title={t("revokeTitle", { label: revoking?.label ?? "" })}
        open={revoking !== undefined}
        onClose={() => setRevoking(undefined)}
        actions={
          <>
            <Button onClick={() => setRevoking(undefined)}>{t("keep")}</Button>
            <Button
              look="danger"
              busy={revoke.isPending}
              onClick={() => revoking && revoke.mutate(revoking.id)}
            >
              {t("confirmRevoke")}
            </Button>
          </>
        }
      >
        <p>{t("revokeText")}</p>
        {revoke.isError && <Problem error={revoke.error} />}
      </Dialog>
    </Section>
  );
}

function useRefresh() {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: KEY });
}

function NewToken({ onDone }: { onDone: () => void }) {
  const call = useCall();
  const [scopes, setScopes] = useState<ReadonlySet<Scope>>(new Set());
  const [missing, setMissing] = useState<"name" | "right">();
  const issue = useMutation({
    mutationFn: (body: { label: string; scopes: Scope[]; expiresInDays: number }) =>
      call("POST /personal-tokens", { body }),
    onSettled: useRefresh(),
  });
  if (issue.data) return <Secret token={issue.data.token} onDone={onDone} />;

  const choose = (scope: Scope, chosen: boolean) => {
    const next = new Set(scopes);
    if (chosen) next.add(scope);
    else next.delete(scope);
    setScopes(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const label = String(form.get("label")).trim();
    if (label === "") return setMissing("name");
    if (scopes.size === 0) return setMissing("right");
    setMissing(undefined);
    issue.mutate({ label, scopes: [...scopes], expiresInDays: Number(form.get("days")) });
  };
  return (
    <form onSubmit={submit}>
      <Stack>
        <TextField
          label={t("label")}
          name="label"
          maxLength={80}
          error={missing === "name" ? t("needsName") : undefined}
          data-first
        />
        <Choices label={t("rights")} error={missing === "right" ? t("needsRight") : undefined}>
          {SCOPES.map((scope) => {
            const read = scope.endsWith(":read");
            // Writing includes reading, so there is nothing left to choose.
            const included = read && scopes.has(scope.replace(":read", ":write") as Scope);
            return (
              <CheckField
                key={scope}
                label={t(scope)}
                checked={included || scopes.has(scope)}
                disabled={included}
                onChange={(event) => choose(scope, event.target.checked)}
              />
            );
          })}
        </Choices>
        <SelectField label={t("expires")} name="days" defaultValue="30">
          {DAYS.map((count) => (
            <option key={count} value={count}>
              {t("days", { count })}
            </option>
          ))}
        </SelectField>
        {issue.isError && <Problem error={issue.error} />}
        <Button look="primary" submit busy={issue.isPending}>
          {t("create")}
        </Button>
      </Stack>
    </form>
  );
}

function Secret({ token, onDone }: { token: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(token).then(() => setCopied(true));
  return (
    <Stack>
      <Notice tone="warn" title={t("secret")}>
        {t("secretText")}
      </Notice>
      <TextField label={t("token")} value={token} readOnly onFocus={(event) => event.target.select()} />
      <Button icon={Copy} onClick={() => void copy()}>
        {copied ? t("copied") : t("copy")}
      </Button>
      <Button look="primary" onClick={onDone}>
        {t("done")}
      </Button>
    </Stack>
  );
}

import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ApiError } from "../api/call.ts";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { TextField } from "../design/Field.tsx";
import { Group, Stack } from "../design/Frame.tsx";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { useSession } from "../session/SessionContext.ts";
import { Problem } from "./Problem.tsx";
import { Loading } from "./Screen.tsx";

const t = texts("signIn", {
  closed: "Nobody can sign in here yet",
  closedText: "This server has no way to sign in set up.",
  test: "This server is for testing. Sign in as one of its test people, or with any code.",
  code: "Code",
  codeHint: "Any text that starts with “code-” makes a test person.",
  go: "Sign in",
});

/** The ways to sign in that this server offers. */
export default function SignIn() {
  const call = useCall();
  const session = useSession();
  const [code, setCode] = useState("");
  const codes = useQuery({
    queryKey: ["sign-in codes"],
    queryFn: async ({ signal }) => {
      try {
        return (await call("GET /dev/signin/codes", {}, { signal })).codes;
      } catch (error) {
        // Without test sign-in the address does not exist.
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
  const signIn = useMutation({
    mutationFn: async (chosen: string) => {
      await call("POST /dev/signin", { body: { code: chosen, redirectUri: `${location.origin}/` } });
      await session.signedIn();
    },
  });

  if (codes.isPending) return <Loading />;
  if (codes.isError) return <Problem error={codes.error} onRetry={() => void codes.refetch()} />;
  if (codes.data === null) return <Notice title={t("closed")}>{t("closedText")}</Notice>;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim() !== "") signIn.mutate(code.trim());
  };
  return (
    <Stack>
      <p>{t("test")}</p>
      <Group>
        {codes.data.map((suggested) => (
          <Button
            key={suggested}
            busy={signIn.isPending && signIn.variables === suggested}
            onClick={() => signIn.mutate(suggested)}
          >
            {suggested}
          </Button>
        ))}
      </Group>
      <form onSubmit={submit}>
        <Stack>
          <TextField
            label={t("code")}
            hint={t("codeHint")}
            value={code}
            autoComplete="off"
            autoCapitalize="none"
            onChange={(event) => setCode(event.target.value)}
          />
          <Button look="primary" submit busy={signIn.isPending && signIn.variables === code.trim()}>
            {t("go")}
          </Button>
        </Stack>
      </form>
      {signIn.isError && <Problem error={signIn.error} />}
    </Stack>
  );
}

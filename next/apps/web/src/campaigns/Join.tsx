import type { InvitationReview } from "@sweetroll/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, MailX } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ApiError } from "../api/call.ts";
import { useChange } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { TextField } from "../design/Field.tsx";
import { Group } from "../design/Frame.tsx";
import { Notice, Section } from "../design/Surface.tsx";
import { formatTime, texts } from "../i18n/texts.ts";
import { LinkButton } from "../shell/links.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { CAMPAIGNS } from "./data.ts";
import { tokenIn } from "./invitation-link.ts";

const t = texts("join", {
  title: "Invitation",
  field: "Invitation link",
  fieldHint: "Paste the link that your GM sent you.",
  needsLink: "Paste the link first.",
  open: "Open the invitation",
  from: "{name} invites you",
  rules: "Played with {system}",
  player: "You join as a player.",
  co_gm: "You join as a co-GM: you see everything and run the campaign with the Game Master (GM).",
  until: "The invitation lasts until {time}.",
  join: "Join",
  decline: "Decline",
  changed: "The campaign changed since you opened the invitation",
  changedText: "Read it once more, then decide.",
  declined: "You declined the invitation",
  unusable: "Ask your GM for a new link.",
  other: "Use another link",
  campaigns: "Your campaigns",
});

/** The token of the link that opened this screen. It leaves the address at once, and so the history. */
function takeToken(): string {
  const token = tokenIn(location.hash);
  if (token !== "") history.replaceState(history.state, "", location.pathname);
  return token;
}

/** Shows what an invitation offers, before someone joins. */
export default function Join() {
  const [token, setToken] = useState(takeToken);
  // The link of another invitation, while this screen is open.
  useEffect(() => {
    const followed = () => setToken((before) => takeToken() || before);
    window.addEventListener("hashchange", followed);
    return () => window.removeEventListener("hashchange", followed);
  }, []);
  return (
    <Screen title={t("title")}>
      {token === "" ? (
        <AskForLink onLink={setToken} />
      ) : (
        <Offer key={token} token={token} onOther={() => setToken("")} />
      )}
    </Screen>
  );
}

function AskForLink({ onLink }: { onLink: (token: string) => void }) {
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = tokenIn(text);
    if (token !== "") return onLink(token);
    event.currentTarget.querySelector("input")?.focus();
    setMissing(true);
  };
  return (
    <form onSubmit={submit}>
      <TextField
        label={t("field")}
        hint={t("fieldHint")}
        value={text}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        error={missing ? t("needsLink") : undefined}
        onChange={(event) => {
          setText(event.target.value);
          setMissing(false);
        }}
      />
      <Button look="primary" wide submit>
        {t("open")}
      </Button>
    </form>
  );
}

function Offer({ token, onOther }: { token: string; onOther: () => void }) {
  const call = useCall();
  const {
    data: offer,
    error,
    refetch,
  } = useQuery({
    queryKey: ["invitation", token],
    queryFn: ({ signal }) => call("POST /invitations/review", { body: { token } }, { signal }),
    // Nothing of an invitation stays after its screen is closed.
    gcTime: 0,
  });
  if (error && !offer)
    return (
      <>
        {error instanceof ApiError && error.status === 404 ? (
          <Notice tone="warn" icon={MailX} title={error.message} urgent>
            {t("unusable")}
          </Notice>
        ) : (
          <Problem error={error} onRetry={() => void refetch()} />
        )}
        <Button onClick={onOther}>{t("other")}</Button>
      </>
    );
  if (!offer) return <Loading />;
  return <Decide offer={offer} token={token} onChanged={async () => void (await refetch())} />;
}

function Decide({
  offer,
  token,
  onChanged,
}: {
  offer: InvitationReview;
  token: string;
  onChanged: () => Promise<void>;
}) {
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const { campaignId } = offer;
  const accept = useChange("POST /invitations/accept", {
    touches: [CAMPAIGNS],
    onDone: () => {
      client.removeQueries({ queryKey: ["invitation"] });
      navigate(`/campaigns/${campaignId}`, { replace: true });
    },
  });
  const decline = useChange("POST /invitations/decline");
  const body = {
    campaignId,
    token,
    expectedInvitationRevision: offer.invitationRevision,
    reviewedAccessRevision: offer.accessRevision,
  };
  const error = accept.error ?? decline.error;
  const changed = error instanceof ApiError && error.code === "conflict";
  const busy = accept.isPending || decline.isPending;
  if (decline.isSuccess)
    return (
      <Notice
        tone="ok"
        title={t("declined")}
        action={<LinkButton to="/campaigns">{t("campaigns")}</LinkButton>}
      />
    );
  const decide = (how: typeof accept | typeof decline) => {
    accept.reset();
    decline.reset();
    how.mutate(
      { body },
      { onError: (error) => error instanceof ApiError && error.code === "conflict" && void onChanged() },
    );
  };
  return (
    <Section title={offer.campaignTitle}>
      <Notice icon={Mail} title={t("from", { name: offer.inviterDisplayName })}>
        {t("rules", { system: offer.systemName })}
      </Notice>
      <p>{t(offer.intendedRole)}</p>
      <p>{t("until", { time: formatTime(offer.expiresAt, { dateStyle: "long" }) })}</p>
      {changed && (
        <Notice tone="warn" title={t("changed")} urgent>
          {t("changedText")}
        </Notice>
      )}
      {error && !changed && <Problem error={error} />}
      <Group>
        <Button look="primary" busy={accept.isPending} disabled={busy} onClick={() => decide(accept)}>
          {t("join")}
        </Button>
        <Button busy={decline.isPending} disabled={busy} onClick={() => decide(decline)}>
          {t("decline")}
        </Button>
      </Group>
    </Section>
  );
}

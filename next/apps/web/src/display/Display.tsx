import { CloudOff, KeyRound, type LucideIcon, RefreshCw, Unplug } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { ApiError } from "../api/call.ts";
import { useCall } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { TextField } from "../design/Field.tsx";
import { Frame, Stack } from "../design/Frame.tsx";
import { Notice } from "../design/Surface.tsx";
import { Unseen } from "../design/Unseen.tsx";
import { texts } from "../i18n/texts.ts";
import { SceneMap, Tokens } from "../scenes/SceneMap.tsx";
import { useSession, useSessionState } from "../session/SessionContext.ts";
import type { SessionState } from "../session/session.ts";
import { AccountScope } from "../shell/AccountScope.tsx";
import { Problem } from "../shell/Problem.tsx";
import { Loading, Screen } from "../shell/Screen.tsx";
import { useStore } from "../sync/SyncContext.ts";
import { credentialOf, keepCredential } from "./credential.ts";
import styles from "./Display.module.css";
import { type Credential, type Display, type DisplayState, watchDisplay } from "./watch.ts";

const t = texts("display", {
  title: "Display",
  become: "Show scenes on this screen",
  about: "A GM finds the code in the campaign, under Displays. This screen then shows the players a scene.",
  signedIn: "You will be signed out on this device",
  signedInText: "A display is for everyone at the table, so nothing of your account stays on it.",
  unsent: {
    one: "{count} change has not reached the server and will be lost",
    other: "{count} changes have not reached the server and will be lost",
  },
  code: "Display code",
  codeHint: "Eight letters and digits.",
  needsCode: "Enter the code.",
  wrong: "This code does not work. It may be too old, or used already: ask the GM for a new one.",
  notOut: "You could not be signed out. Check the connection and try again.",
  connect: "Connect",
  signOutAndConnect: "Sign out and connect",
  connecting: "Connecting",
  nothing: "This display is connected",
  nothingText: "It shows a scene as soon as the GM does.",
  lost: "The connection is lost",
  lostText: "The scene comes back with it.",
  now: "Try now",
  over: "This display is disconnected",
  overText: "Connect it again with a new code.",
  again: "Enter a code",
  other: "Enter another code",
  map: "What the GM shows",
  tokens: "On the map",
});

/** A screen at the table. It knows nothing of anyone's account. */
export default function DisplayPage() {
  const [credential, setCredential] = useState(credentialOf);
  const keep = (next: Credential | undefined) => {
    keepCredential(next);
    setCredential(next);
  };
  if (credential) return <Watching credential={credential} onLeave={() => keep(undefined)} />;
  return <Pairing onPaired={keep} />;
}

function Pairing({ onPaired }: { onPaired: (credential: Credential) => void }) {
  const state = useSessionState();
  const isSignedIn = state.status === "signed-in";
  return (
    <Frame brand={null} places={[]}>
      {state.status === "starting" ? (
        <Loading />
      ) : (
        <Screen title={t("become")}>
          {/* The code that someone typed stays when their account goes. */}
          <div>
            {isSignedIn && (
              <AccountScope accountId={state.account.id}>
                <Leaving />
              </AccountScope>
            )}
          </div>
          <CodeForm action={t(isSignedIn ? "signOutAndConnect" : "connect")} onPaired={onPaired} />
        </Screen>
      )}
    </Frame>
  );
}

/** Whoever is signed in here goes first. */
function Leaving() {
  const openStore = useStore();
  const [unsent, setUnsent] = useState(0);
  useEffect(() => {
    openStore()
      .then((store) => store.unsent())
      .then((waiting) => setUnsent([...waiting.values()].reduce((sum, count) => sum + count, 0)))
      .catch(() => {});
  }, [openStore]);
  return (
    <Stack>
      <Notice title={t("signedIn")}>{t("signedInText")}</Notice>
      {unsent > 0 && <Notice tone="warn" title={t("unsent", { count: unsent })} />}
    </Stack>
  );
}

type Fault = { readonly code?: string; readonly error?: unknown };

function CodeForm({ action, onPaired }: { action: string; onPaired: (credential: Credential) => void }) {
  const call = useCall();
  const session = useSession();
  const [typed, setTyped] = useState("");
  const [fault, setFault] = useState<Fault>({});
  const [busy, setBusy] = useState(false);

  async function pair(code: string): Promise<Fault> {
    // Nothing of an account is left before this becomes everyone's screen.
    if (session.get().status === "signed-in") await session.signOut();
    else if (isLeaving(session.get())) await session.check();
    if (isLeaving(session.get())) return { code: t("notOut") };
    try {
      onPaired(await call("POST /displays/redeem", { body: { code } }));
      return {};
    } catch (error) {
      const isWrong = error instanceof ApiError && [400, 404, 422].includes(error.status);
      return isWrong ? { code: t("wrong") } : { error };
    }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const code = typed.replaceAll(/[^\p{L}\p{N}]/gu, "").toUpperCase();
    if (code === "") return setFault({ code: t("needsCode") });
    setBusy(true);
    setFault(await pair(code));
    setBusy(false);
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Stack>
        <p>{t("about")}</p>
        {fault.error != null && <Problem error={fault.error} />}
        <TextField
          label={t("code")}
          hint={t("codeHint")}
          error={fault.code}
          value={typed}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={32}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Button look="primary" icon={KeyRound} submit busy={busy}>
          {action}
        </Button>
      </Stack>
    </form>
  );
}

/** The sign-out has not reached the server, or something of the account is still on this device. */
const isLeaving = (state: SessionState) => state.status === "signed-out" && state.ending;

const CONNECTING: DisplayState = { status: "connecting" };
const never = () => () => {};

function Watching({ credential, onLeave }: { credential: Credential; onLeave: () => void }) {
  const [display, setDisplay] = useState<Display>();
  useEffect(() => {
    const watched = watchDisplay({ credential });
    setDisplay(watched);
    const { wake, sleep } = watched;
    const seen = () => document.visibilityState === "visible" && wake();
    const back = (event: PageTransitionEvent) => event.persisted && wake();
    addEventListener("online", wake);
    addEventListener("offline", sleep);
    // A page that someone comes back to must not show what it showed when they left.
    addEventListener("pagehide", sleep);
    addEventListener("pageshow", back);
    document.addEventListener("visibilitychange", seen);
    return () => {
      removeEventListener("online", wake);
      removeEventListener("offline", sleep);
      removeEventListener("pagehide", sleep);
      removeEventListener("pageshow", back);
      document.removeEventListener("visibilitychange", seen);
      watched.stop();
    };
  }, [credential]);
  const state = useSyncExternalStore(display?.subscribe ?? never, () => display?.get() ?? CONNECTING);
  const other = (
    <Button look="quiet" icon={KeyRound} onClick={onLeave}>
      {t("other")}
    </Button>
  );
  return (
    <main className={styles.stage}>
      {state.status === "scene" && <Shown {...state} />}
      {state.status === "connecting" && <Message title={t("connecting")} />}
      {state.status === "nothing" && (
        <Message title={t("nothing")} text={t("nothingText")}>
          {other}
        </Message>
      )}
      {state.status === "lost" && (
        <Message icon={CloudOff} title={t("lost")} text={t("lostText")}>
          <Button icon={RefreshCw} onClick={() => display?.wake()}>
            {t("now")}
          </Button>
          {other}
        </Message>
      )}
      {state.status === "over" && (
        <Message icon={Unplug} title={t("over")} text={t("overText")}>
          <Button look="primary" icon={KeyRound} onClick={onLeave}>
            {t("again")}
          </Button>
        </Message>
      )}
    </main>
  );
}

function Shown({ scene, map, faces }: Extract<DisplayState, { status: "scene" }>) {
  const tokens = scene.tokens.map((token) => ({
    ...token,
    picture: token.imageUrl === null ? null : faces.get(token.imageUrl),
  }));
  return (
    <>
      <h1>
        <Unseen>{t("title")}</Unseen>
      </h1>
      <SceneMap key={scene.sceneId} room="display" picture={map} description={t("map")}>
        <Tokens label={t("tokens")} tokens={tokens} />
      </SceneMap>
    </>
  );
}

function Message({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.message} role="status">
      {Icon && <Icon size={32} aria-hidden />}
      <h1>{title}</h1>
      {text && <p>{text}</p>}
      {children && <div className={styles.actions}>{children}</div>}
    </div>
  );
}

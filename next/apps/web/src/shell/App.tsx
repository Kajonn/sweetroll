import { type QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { CloudOff, Lock } from "lucide-react";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { Redirect, Route, Switch, useLocation, useSearch } from "wouter";
import { createQueryClient } from "../api/client.ts";
import { Button } from "../design/Button.tsx";
import { Frame } from "../design/Frame.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { Empty, Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { useSession, useSessionState } from "../session/SessionContext.ts";
import type { SessionState } from "../session/session.ts";
import { Boundary } from "./Boundary.tsx";
import { linkTo } from "./links.tsx";
import { page } from "./pages.ts";
import { isWithin, lastPath, PLACES, startPath } from "./places.ts";
import { Loading, Screen } from "./Screen.tsx";

const t = texts("shell", {
  brand: "Sweetroll",
  welcome: "Welcome to Sweetroll",
  about: "Character sheets, dice and campaigns for the games you play around a table.",
  ending: "Your data is gone from this device",
  endingText: "The server hears of your sign-out as soon as there is a connection.",
  offline: "There is no connection",
  offlineText: "Sweetroll needs one the first time you open it on a device.",
  retry: "Try again",
  expired: "Sign in again to continue",
  expiredText: "What is on this device stays readable until then.",
  signIn: "Sign in",
  lost: "Nothing is here",
  lostText: "The address is wrong, or what was here is gone.",
  home: "Go to your characters",
});

const SignIn = page(() => import("./SignIn.tsx"));
const Account = page(() => import("../account/Account.tsx"));
const Later = page(() => import("./Later.tsx"));

export function App() {
  const state = useSessionState();
  if (state.status === "signed-in") return <SignedIn key={state.account.id} state={state} />;
  return (
    <Queries>
      <Frame brand={null} places={[]}>
        <Outside state={state} />
      </Frame>
    </Queries>
  );
}

/** Each signed-in account, and nobody, has a memory of its own. */
function Queries({ children }: { children: ReactNode }) {
  const [client] = useState<QueryClient>(createQueryClient);
  useEffect(() => () => client.clear(), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function Outside({ state }: { state: Exclude<SessionState, { status: "signed-in" }> }) {
  const session = useSession();
  if (state.status === "starting") return <Loading />;
  if (state.status === "unreachable")
    return (
      <Screen title={t("welcome")}>
        <Notice
          tone="warn"
          icon={CloudOff}
          title={t("offline")}
          action={<Button onClick={() => void session.check()}>{t("retry")}</Button>}
        >
          {t("offlineText")}
        </Notice>
      </Screen>
    );
  return (
    <Screen title={t("welcome")}>
      <p>{t("about")}</p>
      {state.ending && (
        <Notice tone="warn" icon={CloudOff} title={t("ending")}>
          {t("endingText")}
        </Notice>
      )}
      <Suspense fallback={<Loading />}>
        <SignIn />
      </Suspense>
    </Screen>
  );
}

function SignedIn({ state }: { state: Extract<SessionState, { status: "signed-in" }> }) {
  const [path] = useLocation();
  const search = useSearch();
  useEffect(() => {
    if (path !== "/") lastPath.write(search === "" ? path : `${path}?${search}`);
  }, [path, search]);
  useStartOfScreen(path);

  return (
    <Queries>
      <ReadAgain trust={state.trust} />
      <Frame
        brand={linkTo("/characters")(t("brand"))}
        places={PLACES.map(({ path: place, name, icon }) => ({
          name: name(),
          icon,
          current: isWithin(path, place),
          link: linkTo(place),
        }))}
      >
        {state.trust === "expired" && <Expired />}
        <Boundary at={path}>
          <Suspense fallback={<Loading />}>
            <Routes />
          </Suspense>
        </Boundary>
      </Frame>
    </Queries>
  );
}

/** What was refused while the sign-in was over is asked for again. */
function ReadAgain({ trust }: { trust: string }) {
  const queries = useQueryClient();
  const before = useRef(trust);
  useEffect(() => {
    if (before.current === "expired" && trust === "confirmed") void queries.invalidateQueries();
    before.current = trust;
  }, [trust, queries]);
  return null;
}

function Routes() {
  return (
    <Switch>
      <Route path="/">
        <Redirect to={startPath(lastPath.read())} replace />
      </Route>
      <Route path="/account" component={Account} />
      <Route path="/characters" component={Later} />
      <Route path="/campaigns" component={Later} />
      <Route path="/systems" component={Later} />
      <Route>
        <Lost />
      </Route>
    </Switch>
  );
}

function Lost() {
  return (
    <Screen title={t("lost")}>
      <Empty title={t("lostText")} action={linkTo("/characters")(t("home"))} />
    </Screen>
  );
}

/** The sign-in opens over the screen, so nothing that someone typed is lost. */
function Expired() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Notice
        tone="warn"
        icon={Lock}
        title={t("expired")}
        urgent
        action={
          <Button look="primary" onClick={() => setOpen(true)}>
            {t("signIn")}
          </Button>
        }
      >
        {t("expiredText")}
      </Notice>
      <Dialog title={t("expired")} open={open} onClose={() => setOpen(false)}>
        <Suspense fallback={<Loading />}>
          <SignIn />
        </Suspense>
      </Dialog>
    </>
  );
}

/**
 * A link starts the next screen at its top, and a screen reader goes on
 * there. Going back is the browser's: it returns to where someone was.
 */
function useStartOfScreen(path: string): void {
  const before = useRef(path);
  const wentBack = useRef(false);
  useEffect(() => {
    const back = () => {
      wentBack.current = true;
    };
    // Before the router hears of it.
    window.addEventListener("popstate", back, { capture: true });
    return () => window.removeEventListener("popstate", back, { capture: true });
  }, []);
  useEffect(() => {
    if (before.current === path) return;
    before.current = path;
    if (!wentBack.current) {
      window.scrollTo(0, 0);
      document.getElementById("content")?.focus({ preventScroll: true });
    }
    wentBack.current = false;
  }, [path]);
}

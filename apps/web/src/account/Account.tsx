import { LogOut } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "../design/Button.tsx";
import { CheckField } from "../design/Field.tsx";
import { Columns } from "../design/Frame.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { Notice, Section } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { DebugOnly, debugSetting, useDebug } from "../session/debug.tsx";
import { useAccount, useSession } from "../session/SessionContext.ts";
import { Screen } from "../shell/Screen.tsx";
import { useStore } from "../sync/SyncContext.ts";
import { Appearance } from "./Appearance.tsx";
import { Dice } from "./Dice.tsx";
import { Install } from "./Install.tsx";
import { Tokens } from "./Tokens.tsx";

const t = texts("account", {
  title: "Account",
  signedInAs: "Signed in as {name}",
  noName: "Signed in",
  signOut: "Sign out",
  confirmTitle: "Sign out on this device?",
  confirm: "Your characters are removed from this device. They stay in your account.",
  unsent: {
    one: "{count} change has not reached the server and will be lost",
    other: "{count} changes have not reached the server and will be lost",
  },
  stay: "Stay signed in",
  developer: "Developer tools",
  debug: "Show debug information",
  debugHint: "Technical IDs, revisions and diagnostics, on this device only.",
  accountId: "Account ID",
});

export default function Account() {
  const account = useAccount();
  const debug = useDebug();
  return (
    <Screen
      title={t("title")}
      detail={account.displayName === null ? t("noName") : t("signedInAs", { name: account.displayName })}
      actions={<SignOut />}
    >
      <Columns
        main={
          <>
            <Appearance />
            <Install />
            {account.simulatedDice && <Dice />}
          </>
        }
        side={
          <>
            <Tokens />
            <Section title={t("developer")}>
              <CheckField
                label={t("debug")}
                hint={t("debugHint")}
                switched
                checked={debug}
                onChange={(event) => debugSetting.write(event.target.checked ? "on" : null)}
              />
              <DebugOnly>
                <p>
                  {t("accountId")}: <code>{account.id}</code>
                </p>
              </DebugOnly>
            </Section>
          </>
        }
      />
    </Screen>
  );
}

function SignOut() {
  const session = useSession();
  const [, navigate] = useLocation();
  const openStore = useStore();
  const [asking, setAsking] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const ask = async () => {
    const store = await openStore().catch(() => undefined);
    const waiting = await store?.unsent().catch(() => undefined);
    setUnsent([...(waiting?.values() ?? [])].reduce((sum, count) => sum + count, 0));
    setAsking(true);
  };
  return (
    <>
      <Button icon={LogOut} onClick={() => void ask()}>
        {t("signOut")}
      </Button>
      <Dialog
        title={t("confirmTitle")}
        open={asking}
        onClose={() => setAsking(false)}
        actions={
          <>
            <Button onClick={() => setAsking(false)}>{t("stay")}</Button>
            <Button
              look="primary"
              onClick={() => {
                void session.signOut();
                // Whoever signs in next starts at the beginning.
                navigate("/", { replace: true });
              }}
            >
              {t("signOut")}
            </Button>
          </>
        }
      >
        {unsent > 0 && <Notice tone="warn" title={t("unsent", { count: unsent })} />}
        <p>{t("confirm")}</p>
      </Dialog>
    </>
  );
}

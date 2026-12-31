import type { Session } from "./session.ts";
import { deviceSetting } from "./device.ts";

// What this browser chose comes first, then what the account chose, then the
// device's own setting. `index.html` does the same before anything is drawn.

export const deviceTheme = deviceSetting("sweetroll.theme");

export type Theme = "light" | "dark";
const isTheme = (value: unknown): value is Theme => value === "light" || value === "dark";

export function resolveTheme(device: unknown, account: unknown, dark: boolean): Theme {
  if (isTheme(device)) return device;
  if (isTheme(account)) return account;
  return dark ? "dark" : "light";
}

/** Keeps the page in the right theme for as long as it is open. */
export function followTheme(session: Session): void {
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    const state = session.get();
    const account = state.status === "signed-in" ? state.account.preferences.theme : null;
    document.documentElement.dataset.theme = resolveTheme(deviceTheme.read(), account, dark.matches);
  };
  apply();
  dark.addEventListener("change", apply);
  deviceTheme.subscribe(apply);
  session.subscribe(apply);
}

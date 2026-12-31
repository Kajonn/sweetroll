import type { Preferences } from "@sweetroll/contracts";
import { ApiError, type Call, type CallOutput } from "../api/call.ts";
import { type DeviceSetting, deviceSetting } from "./device.ts";

// Who is signed in. The browser remembers the account, so the app opens
// without waiting for the server and also without a network. The server's
// answer then confirms it, or says that it is over.

export type Account = {
  id: string;
  displayName: string | null;
  preferences: Preferences;
  simulatedDice: boolean;
};

export type SessionState =
  | { status: "starting" }
  /** Nobody is remembered here, and the server cannot be asked. */
  | { status: "unreachable" }
  /** `ending`: the server has not heard of the sign-out yet. */
  | { status: "signed-out"; ending: boolean }
  /** `expired`: what this device holds stays readable, and the server wants a new sign-in. */
  | { status: "signed-in"; account: Account; trust: "unchecked" | "confirmed" | "expired" };

export type Session = {
  get(): SessionState;
  subscribe(listener: () => void): () => void;
  /** Asks the server who is signed in. */
  check(): Promise<void>;
  /** After a sign-in with the server. */
  signedIn(): Promise<void>;
  /** The server refused a request because the sign-in is over. */
  expired(): void;
  /** Removes everything of the account from this device at once, also without a network. */
  signOut(): Promise<void>;
  changePreferences(change: Partial<Preferences>): Promise<void>;
};

const ACCOUNT = "sweetroll.account";
const ENDING = "sweetroll.ending";

export function createSession({
  call,
  forget,
  reload,
  stored = { account: deviceSetting(ACCOUNT), ending: deviceSetting(ENDING) },
}: {
  call: Call;
  /** Removes what this device keeps of an account. */
  forget: (accountId: string) => Promise<void>;
  /** Starts the page again, when another tab signed someone else in. */
  reload: () => void;
  stored?: { account: DeviceSetting; ending: DeviceSetting };
}): Session {
  const listeners = new Set<() => void>();
  // An answer counts only if nothing happened since the question.
  let turn = 0;
  let state: SessionState = initial();

  function initial(): SessionState {
    if (stored.ending.read() !== null) return { status: "signed-out", ending: true };
    const account = remembered();
    return account === undefined
      ? { status: "starting" }
      : { status: "signed-in", account, trust: "unchecked" };
  }

  function remembered(): Account | undefined {
    try {
      return (JSON.parse(stored.account.read() ?? "null") as Account | null) ?? undefined;
    } catch {
      return undefined;
    }
  }

  function become(next: SessionState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  async function check(): Promise<void> {
    const ending = stored.ending.read();
    if (ending !== null) return end(ending);
    const mine = ++turn;
    let answer: CallOutput<"GET /session">;
    try {
      answer = await call("GET /session");
    } catch {
      if (mine === turn && state.status !== "signed-in") become({ status: "unreachable" });
      return;
    }
    if (mine !== turn) return;
    if (answer.state !== "authenticated") {
      become(
        state.status === "signed-in"
          ? { ...state, trust: "expired" }
          : { status: "signed-out", ending: false },
      );
      return;
    }
    const { user, preferences, simulatedDice } = answer;
    const before = remembered();
    if (before !== undefined && before.id !== user.id) {
      // The screens of the one before would now ask the server as someone else.
      become({ status: "starting" });
      await forget(before.id).catch(() => {});
      if (mine !== turn) return;
    }
    const account: Account = { id: user.id, displayName: user.displayName, preferences, simulatedDice };
    remember(account);
    become({ status: "signed-in", account, trust: "confirmed" });
  }

  let writing = false;
  function remember(account: Account | null): void {
    writing = true;
    stored.account.write(account && JSON.stringify(account));
    writing = false;
  }

  /** Removes the account from this device and from the server. What fails is done at the next start. */
  async function end(accountId: string): Promise<void> {
    const forgotten = forget(accountId).then(yes, no);
    const ended = call("DELETE /session").then(
      yes,
      // A refusal means that the server has no such session any more, which is what was asked for.
      (error: unknown) => error instanceof ApiError && !error.passing,
    );
    if (!(await forgotten) || !(await ended)) return;
    stored.ending.write(null);
    if (state.status === "signed-out") become({ status: "signed-out", ending: false });
  }

  stored.account.subscribe(() => {
    if (writing) return;
    const account = remembered();
    turn += 1;
    if (account === undefined) become({ status: "signed-out", ending: stored.ending.read() !== null });
    else if (state.status === "signed-in" && state.account.id === account.id) become({ ...state, account });
    else reload();
  });

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check,
    async signedIn() {
      // The new session replaced the one that was still to be ended.
      stored.ending.write(null);
      await check();
    },
    expired() {
      if (state.status === "signed-in" && state.trust !== "expired") become({ ...state, trust: "expired" });
    },
    async signOut() {
      if (state.status !== "signed-in") return;
      const { id } = state.account;
      turn += 1;
      // First the note that it has to end: a page that closes here goes on at the next start.
      stored.ending.write(id);
      remember(null);
      become({ status: "signed-out", ending: true });
      await end(id);
    },
    async changePreferences(change) {
      const preferences = await call("PATCH /session/preferences", {
        body: { ...change, idempotencyKey: crypto.randomUUID() },
      });
      if (state.status !== "signed-in") return;
      const account = { ...state.account, preferences };
      remember(account);
      become({ ...state, account });
    },
  };
}

const yes = () => true;
const no = () => false;

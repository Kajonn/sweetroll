// One tab per browser edits a character. The browser gives the lock to the
// next tab when this one closes, crashes or lets go.

export type LockState = "asking" | "elsewhere" | "held" | "unsupported";

/** Asks for the lock and waits for it. Returns how to let go. */
export function askForLock(
  name: string,
  onChange: (state: LockState) => void,
  // Browsers offer it on secure pages only.
  locks: LockManager | undefined = navigator.locks,
): () => void {
  if (locks === undefined) {
    onChange("unsupported");
    return () => {};
  }
  const asking = new AbortController();
  let letGo = () => {};
  const until = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let held = false;
  const hold = () => {
    held = true;
    if (!asking.signal.aborted) onChange("held");
    return until;
  };
  locks.request(name, { signal: asking.signal }, hold).catch((error: unknown) => {
    if (!asking.signal.aborted) throw error;
  });
  // Free locks are given in the order they are asked for, so by the answer to
  // this question the lock is either held or with another tab.
  void locks.query().then(() => {
    if (!held && !asking.signal.aborted) onChange("elsewhere");
  });
  return () => {
    asking.abort();
    letGo();
  };
}

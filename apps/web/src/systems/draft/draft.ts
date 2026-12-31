import { ApiError } from "../../api/call.ts";

// The working copy of a system or extension while someone edits it. What they
// see changes at once; the server hears of it when they pause. A save names
// the revision it was made from, so work from another device is never lost
// without a word.

export type DraftStatus =
  | "saved"
  | "saving"
  /** The server cannot be reached; the copy waits on this page. */
  | "pending"
  /** The draft was changed somewhere else, and someone has to choose. */
  | "review"
  /** The server does not take it as it is. */
  | "correction"
  | "signIn";

export type DraftState<Document> = {
  readonly document: Document;
  readonly status: DraftStatus;
  /** The server's revision that the document came from or was saved as. */
  readonly revision: number;
  readonly undo: boolean;
  readonly redo: boolean;
  /** Why the server does not take the document. */
  readonly refusal: ApiError | undefined;
};

type Save<Document> = (
  document: Document,
  meta: { expectedRevision: number; idempotencyKey: string },
) => Promise<{ revision: number }>;

const PAUSE_MS = 600;
/** Edits of the same value this close together are undone in one step. */
const SAME_EDIT_MS = 1500;
const LONGEST_WAIT_MS = 30_000;
const MOST_STEPS = 100;

export class Draft<Document extends object> {
  readonly #save: Save<Document>;
  readonly #listeners = new Set<() => void>();
  #state: DraftState<Document>;
  /** What the server has. */
  #saved: Document;
  #past: Document[] = [];
  #future: Document[] = [];
  #lastEdit: { about: string; at: number } | undefined;
  /** Sent, and without an answer. The same one is asked again, so that it is saved once. */
  #attempt: { document: Document; expectedRevision: number; idempotencyKey: string } | undefined;
  #sending: Promise<void> | undefined;
  #failures = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #latestRevision: number | undefined;

  constructor(saved: { revision: number; document: Document }, save: Save<Document>) {
    this.#save = save;
    this.#saved = saved.document;
    this.#state = { ...saved, status: "saved", undo: false, redo: false, refusal: undefined };
  }

  readonly get = (): DraftState<Document> => this.#state;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Changes the document. `about` names the value that someone types, so that undo takes back the whole word. */
  edit(change: (document: Document) => Document, about?: string): void {
    const { document } = this.#state;
    const next = change(document);
    if (next === document) return;
    const last = this.#lastEdit;
    const goesOn = about !== undefined && last?.about === about && Date.now() - last.at < SAME_EDIT_MS;
    if (!goesOn) this.#past = [...this.#past.slice(1 - MOST_STEPS), document];
    this.#future = [];
    this.#lastEdit = about === undefined ? undefined : { about, at: Date.now() };
    this.#show(next);
  }

  undo(): void {
    const before = this.#past.pop();
    if (before === undefined) return;
    this.#future.push(this.#state.document);
    this.#lastEdit = undefined;
    this.#show(before);
  }

  redo(): void {
    const after = this.#future.pop();
    if (after === undefined) return;
    this.#past.push(this.#state.document);
    this.#lastEdit = undefined;
    this.#show(after);
  }

  /** Takes the draft of the other place. What was here can be undone to. */
  takeTheirs(theirs: { revision: number; document: Document }): void {
    this.#past = [...this.#past, this.#state.document];
    this.#future = [];
    this.#latestRevision = undefined;
    this.#saved = theirs.document;
    this.#update({ ...theirs, status: "saved" });
  }

  /** Puts the document of this page in the place of the other one. */
  keepMine(): void {
    if (this.#latestRevision === undefined) return;
    this.#update({ revision: this.#latestRevision, status: "saving" });
    this.#latestRevision = undefined;
    this.#sendAfter(0);
  }

  /** Another command changed the draft on the server, such as a new picture: the same change is made here. */
  changedOnServer(change: (document: Document) => Document, revision: number): void {
    this.#saved = change(this.#saved);
    this.#past = this.#past.map(change);
    this.#future = this.#future.map(change);
    this.#update({ document: change(this.#state.document), revision });
    if (this.#unsaved()) this.#sendAfter(PAUSE_MS);
  }

  /** Saves at once. Resolves with whether the server has everything. */
  async flush(): Promise<boolean> {
    clearTimeout(this.#timer);
    while (this.#unsaved() && this.#state.status !== "review") {
      const { document } = this.#state;
      await this.#send();
      if (this.#state.status !== "saving" && this.#state.document === document) break;
    }
    return !this.#unsaved();
  }

  /** Tries again now, such as after the connection or the sign-in came back. */
  retry(): void {
    if (this.#unsaved() && this.#state.status !== "review") this.#sendAfter(0);
  }

  #unsaved = (): boolean => this.#state.document !== this.#saved;

  #show(document: Document): void {
    const waits = this.#state.status === "review" || this.#state.status === "pending";
    // Undone back to what the server has: there is nothing to save.
    const status = document === this.#saved && !this.#sending ? "saved" : "saving";
    this.#update({ document, ...(waits ? {} : { status }) });
    if (!waits && status === "saving") this.#sendAfter(PAUSE_MS);
  }

  #update(change: Partial<DraftState<Document>>): void {
    this.#state = {
      ...this.#state,
      refusal: undefined,
      ...change,
      undo: this.#past.length > 0,
      redo: this.#future.length > 0,
    };
    for (const listener of this.#listeners) listener();
  }

  #sendAfter(delay: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#send(), delay);
  }

  #send(): Promise<void> {
    this.#sending ??= this.#sendOnce().finally(() => {
      this.#sending = undefined;
    });
    return this.#sending;
  }

  async #sendOnce(): Promise<void> {
    if (!this.#unsaved()) return;
    const { document, revision } = this.#state;
    this.#attempt ??= { document, expectedRevision: revision, idempotencyKey: crypto.randomUUID() };
    const { document: sent, ...meta } = this.#attempt;
    try {
      const answer = await this.#save(sent, meta);
      this.#attempt = undefined;
      this.#failures = 0;
      this.#saved = sent;
      this.#update({ revision: answer.revision, status: this.#unsaved() ? "saving" : "saved" });
      if (this.#unsaved()) this.#sendAfter(PAUSE_MS);
    } catch (error) {
      this.#failed(error);
    }
  }

  #failed(error: unknown): void {
    if (!(error instanceof ApiError)) throw error;
    if (error.passing) {
      this.#failures += 1;
      this.#update({ status: "pending" });
      this.#sendAfter(error.retryAfterMs ?? Math.min(1000 * 2 ** this.#failures, LONGEST_WAIT_MS));
      return;
    }
    this.#attempt = undefined;
    const { latestRevision } = (error.details ?? {}) as { latestRevision?: number };
    if (error.code === "conflict" && typeof latestRevision === "number") {
      this.#latestRevision = latestRevision;
      this.#update({ status: "review" });
    } else if (error.code === "unauthenticated") this.#update({ status: "signIn" });
    else this.#update({ status: "correction", refusal: error });
  }
}

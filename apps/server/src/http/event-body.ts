import { Readable } from "node:stream";

// The body of a stream of server-sent events. It holds back what a slow
// client has not read yet, up to a limit, and refuses more after that.

const HIGH_WATER_MARK = 64 * 1024;

export class EventBody extends Readable {
  #full = false;
  #finished = false;
  readonly #resume: () => void;

  /** `resume` is called when a client that was behind has read what waited for it. */
  constructor(resume: () => void) {
    super({ highWaterMark: HIGH_WATER_MARK });
    this.#resume = resume;
  }

  override _read(): void {
    if (!this.#full) return;
    this.#full = false;
    // Not from within the read itself, which may be part of a write.
    setImmediate(this.#resume);
  }

  /** Whether the client is behind, so that nothing more is taken for now. */
  get full(): boolean {
    return this.#full;
  }

  /** False when the client is behind: the event is not sent. */
  send(event: string, data: unknown): boolean {
    return this.#write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  /** Lets the client, and every proxy on the way, know that the stream still lives. */
  beat(): void {
    this.#write(":\n\n");
  }

  /** Ends the stream after what was sent. Nothing more is taken from now on. */
  finish(): void {
    if (this.#finished || this.destroyed) return;
    this.#finished = true;
    this.push(null);
  }

  #write(text: string): boolean {
    if (this.#full || this.#finished || this.destroyed) return false;
    this.#full = !this.push(text);
    return true;
  }
}

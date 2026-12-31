// What src/early/script.ts asked for before the app had loaded. The app takes
// each answer once, in place of its own first question.

export type Early = {
  readonly answers: Map<string, Promise<Response>>;
  /** Open streams, with what they said so far. */
  readonly streams: Map<string, { source: EventSource; heard: MessageEvent[] }>;
};

declare global {
  interface Window {
    early?: Early;
  }
}

/** The answer to a question that was asked early. */
export function takeAnswer(address: string): Promise<Response> | undefined {
  const answer = window.early?.answers.get(address);
  window.early?.answers.delete(address);
  return answer;
}

/** A stream that was opened early. It repeats what it said, once whoever takes it listens. */
export function takeStream(address: string): EventSource | undefined {
  const { href } = new URL(address, location.href);
  const stream = window.early?.streams.get(href);
  if (stream === undefined) return undefined;
  window.early?.streams.delete(href);
  const { source, heard } = stream;
  const already = [...heard];
  queueMicrotask(() => {
    for (const event of already)
      if (source.readyState !== source.CLOSED)
        source.dispatchEvent(new MessageEvent(event.type, { data: event.data }));
  });
  return source;
}

/** Whatever nobody took by now is too old to be used. */
export function dropEarly(): void {
  for (const { source } of window.early?.streams.values() ?? []) source.close();
  delete window.early;
}

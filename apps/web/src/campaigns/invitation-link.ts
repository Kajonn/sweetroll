// An invitation is handed over outside of Sweetroll, as a link. Its token stands
// after the "#", which a browser never sends to a server, so no log ever has it.

export const JOIN = "/campaigns/join";

export const linkOf = (token: string, origin = location.origin): string => `${origin}${JOIN}#${token}`;

/** The token of a link, or of what someone copied from it. */
export function tokenIn(text: string): string {
  const [, afterLast] = /#([^#]*)$/.exec(text) ?? [];
  return (afterLast ?? text).trim();
}

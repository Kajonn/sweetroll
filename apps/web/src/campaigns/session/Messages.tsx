import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWatching } from "../../dice/useWatching.ts";
import { texts } from "../../i18n/texts.ts";
import { cameTo } from "../../rolls/outcome.ts";
import type { Listener } from "../data.ts";
import styles from "./Messages.module.css";
import { createNews } from "./messages.ts";
import { isRoll, type TableEvent, tableTitle } from "./rolls.ts";

const t = texts("live", {
  note: "Note from {name}: {title}",
  more: { one: "and {count} more", other: "and {count} more" },
});

const SHOWN = 3;
/** Six seconds to read it, and a moment to fade. */
const LASTS_MS = 6_240;

type Message = { readonly id: string; readonly text: string };

/** Tells for a moment what others at the table just did. The activity keeps it. */
export function Messages({
  campaignId,
  events,
  listen,
  userId,
  nameOf,
}: {
  campaignId: string;
  events: readonly TableEvent[];
  /** Passes on what happens from now on. */
  listen: (onChange: Listener["onChange"]) => () => void;
  /** Who looks at it, and knows what they did. */
  userId: string;
  nameOf: (event: TableEvent) => string;
}) {
  const [news] = useState(createNews);
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const names = useRef(nameOf);
  names.current = nameOf;
  const landed = useWatching(campaignId, listen);
  useEffect(() => listen(news.onChange), [listen, news]);
  useEffect(() => {
    const tell = async (event: TableEvent) => {
      // While its dice fall on this screen, they are the news.
      if (event.sourceRollId) await landed(event.sourceRollId);
      const message = { id: event.eventId, text: textOf(event, names.current) };
      setMessages((before) => [...before, message]);
      // Each leaves by itself, also when another one follows.
      setTimeout(() => setMessages((now) => now.filter((other) => other !== message)), LASTS_MS);
    };
    for (const event of news.take(events)) if (event.actorId !== userId) void tell(event);
  }, [events, news, userId, landed]);
  const shown = messages.slice(-SHOWN);
  const others = messages.length - shown.length;
  return createPortal(
    <div className={styles.messages} role="status">
      {shown.length > 0 && (
        <ul>
          {shown.map(({ id, text }) => (
            <li key={id}>{text}</li>
          ))}
          {others > 0 && <li>{t("more", { count: others })}</li>}
        </ul>
      )}
    </div>,
    document.body,
  );
}

function textOf(event: TableEvent, nameOf: (event: TableEvent) => string): string {
  if (isRoll(event)) return [tableTitle(event), ...cameTo(event.roll)].join(" · ");
  return t("note", { name: nameOf(event), title: event.noteTitle ?? "" });
}

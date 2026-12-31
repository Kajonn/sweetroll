import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { texts } from "../../i18n/texts.ts";
import { cameTo } from "../../rolls/outcome.ts";
import { useCampaign } from "../CampaignContext.ts";
import { nameIn } from "../people.ts";
import styles from "./LiveMessages.module.css";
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
export default function LiveMessages({ events }: { events: readonly TableEvent[] }) {
  const { listen, overview } = useCampaign();
  const { userId } = overview.you;
  const [news] = useState(createNews);
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const people = useRef(overview);
  people.current = overview;
  useEffect(() => listen({ onChange: news.onChange, onBehind: () => {} }), [listen, news]);
  useEffect(() => {
    const others = news.take(events).filter(({ actorId }) => actorId !== userId);
    const said = others.map((event) => ({ id: event.eventId, text: textOf(event, people.current) }));
    if (said.length === 0) return;
    setMessages((before) => [...before, ...said]);
    // Each leaves by itself, also when another one follows.
    setTimeout(() => setMessages((now) => now.filter((message) => !said.includes(message))), LASTS_MS);
  }, [events, news, userId]);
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

function textOf(event: TableEvent, people: Parameters<typeof nameIn>[0]): string {
  if (isRoll(event)) return [tableTitle(event), ...cameTo(event.roll)].join(" · ");
  return t("note", { name: nameIn(people, event.actorId), title: event.noteTitle ?? "" });
}

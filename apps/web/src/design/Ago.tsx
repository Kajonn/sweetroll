import { useEffect, useState } from "react";
import { currentLocale, formatTime } from "../i18n/texts.ts";

const MINUTE = 60_000;
const UNITS = [
  ["minute", MINUTE, 60],
  ["hour", 60 * MINUTE, 24],
  ["day", 24 * 60 * MINUTE, 7],
] as const;

/** How long ago something was, up to a week; after that its date. */
export function agoText(at: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(at));
  const words = new Intl.RelativeTimeFormat(currentLocale(), { numeric: "auto", style: "long" });
  if (ms < MINUTE) return words.format(0, "second");
  const unit = UNITS.find(([, size, most]) => ms / size < most);
  return unit ? words.format(-Math.floor(ms / unit[1]), unit[0]) : formatTime(at, { dateStyle: "medium" });
}

export function Ago({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={at} title={formatTime(at)}>
      {agoText(at, now)}
    </time>
  );
}

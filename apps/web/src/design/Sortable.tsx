import { GripVertical } from "lucide-react";
import { type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { texts } from "../i18n/texts.ts";
import { IconButton } from "./Button.tsx";
import { List } from "./List.tsx";
import styles from "./Sortable.module.css";
import { Unseen } from "./Unseen.tsx";

const t = texts("sortable", {
  move: "Move {name}. Use the arrow keys, or drag it.",
  moved: "{name} is number {place} of {count}",
});

/** Close to the edge of the screen the page moves along. */
const EDGE = 72;
const STEP = 14;

type Drag = {
  readonly from: number;
  to: number;
  readonly rows: readonly HTMLElement[];
  /** Where each row is on the page. */
  readonly places: readonly { top: number; height: number }[];
  readonly startY: number;
};

/** A list that people put in order, with a finger, a mouse or the arrow keys. */
export function SortableList<One extends { readonly id: string }>({
  label,
  items,
  name,
  onMove,
  children,
}: {
  label: string;
  items: readonly One[];
  name: (one: One) => string;
  onMove: (from: number, to: number) => void;
  /** Draws a row with its handle. */
  children: (one: One, handle: ReactNode, index: number) => ReactNode;
}) {
  const drag = useRef<Drag>(undefined);
  const wanted = useRef<HTMLElement>(undefined);
  const [said, setSaid] = useState("");
  // The browser takes the focus away from what moves within the page.
  useLayoutEffect(() => {
    wanted.current?.focus();
    wanted.current = undefined;
  });

  const move = (from: number, to: number) => {
    const one = items[from];
    if (one === undefined || to < 0 || to >= items.length || to === from) return;
    setSaid(t("moved", { name: name(one), place: to + 1, count: items.length }));
    onMove(from, to);
  };
  const handle = (one: One, index: number) => (
    <IconButton
      icon={GripVertical}
      label={t("move", { name: name(one) })}
      className={styles.handle}
      onKeyDown={(event) => {
        const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (by === undefined) return;
        event.preventDefault();
        wanted.current = event.currentTarget;
        move(index, index + by);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = begin(event, index);
      }}
      onPointerMove={(event) => drag.current && follow(drag.current, event)}
      onPointerUp={() => {
        const { from, to } = drag.current ?? { from: index, to: index };
        end(drag.current);
        drag.current = undefined;
        move(from, to);
      }}
      onPointerCancel={() => {
        end(drag.current);
        drag.current = undefined;
      }}
    />
  );
  return (
    <div>
      <List label={label}>
        {items.map((one, index) => children(one, items.length > 1 && handle(one, index), index))}
      </List>
      <div role="status">
        <Unseen>{said}</Unseen>
      </div>
    </div>
  );
}

function begin({ currentTarget, pageY }: PointerEvent<HTMLElement>, from: number): Drag {
  const rows = [...(currentTarget.closest("ul")?.children ?? [])] as HTMLElement[];
  const places = rows.map((row) => {
    const { top, height } = row.getBoundingClientRect();
    return { top: top + window.scrollY, height };
  });
  rows[from]?.classList.add(styles.dragged ?? "");
  return { from, to: from, rows, places, startY: pageY };
}

/** Moves the row along, and makes room where it would go. */
function follow(drag: Drag, { pageY, clientY }: PointerEvent): void {
  const { from, rows, places, startY } = drag;
  const own = places[from];
  if (own === undefined) return;
  const by = pageY - startY;
  const middle = own.top + own.height / 2 + by;
  drag.to = places.filter(({ top, height }, index) => index !== from && top + height / 2 < middle).length;
  for (const [index, row] of rows.entries()) {
    const makesRoom =
      index > from && index <= drag.to ? -own.height : index < from && index >= drag.to ? own.height : 0;
    row.style.transform = `translateY(${index === from ? by : makesRoom}px)`;
  }
  if (clientY < EDGE) window.scrollBy(0, -STEP);
  if (clientY > window.innerHeight - EDGE) window.scrollBy(0, STEP);
}

function end(drag: Drag | undefined): void {
  for (const row of drag?.rows ?? []) {
    row.style.transform = "";
    row.classList.remove(styles.dragged ?? "");
  }
}

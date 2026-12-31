import { useState } from "react";
import { TextField } from "./Field.tsx";
import { Row } from "./List.tsx";
import { More } from "./More.tsx";
import { SortableList } from "./Sortable.tsx";
import type { Stories } from "./stories/story.ts";

const ATTRIBUTES = [
  { id: "might", name: "Might", detail: "Whole number, 0 to 20" },
  { id: "guard", name: "Guard", detail: "Calculated: 10 + Might" },
  { id: "health", name: "Health", detail: "Resource, 0 to 10" },
];

function Order() {
  const [items, setItems] = useState(ATTRIBUTES);
  return (
    <SortableList
      label="Attributes"
      items={items}
      name={(item) => item.name}
      onMove={(from, to) => setItems((before) => before.toSpliced(from, 1).toSpliced(to, 0, before[from]!))}
    >
      {({ id, name, detail }, handle) => <Row key={id} title={name} detail={detail} handle={handle} />}
    </SortableList>
  );
}

export default {
  title: "Order and settings",
  stories: {
    "In order": () => <Order />,
    "More settings": () => (
      <More label="More settings" open>
        <TextField label="Name in formulas" defaultValue="might" />
      </More>
    ),
  },
} satisfies Stories;

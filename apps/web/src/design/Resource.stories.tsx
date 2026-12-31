import { useState } from "react";
import { Resource } from "./Resource.tsx";
import { Section } from "./Surface.tsx";
import type { Stories } from "./stories/story.ts";

function Live({ name, start, max, step = 1 }: { name: string; start: number; max: number; step?: number }) {
  const [current, setCurrent] = useState(start);
  const keep = (value: number) => setCurrent(Math.min(max, Math.max(0, value)));
  return (
    <Resource
      name={name}
      current={current}
      min={0}
      max={max}
      step={step}
      onAdjust={(delta) => keep(current + delta)}
      onSet={keep}
      onSetMaximum={() => {}}
    />
  );
}

export default {
  title: "Resource",
  stories: {
    Several: () => (
      <Section title="Combat">
        <Live name="Health" start={12} max={20} />
        <Live name="Determination and inner calm" start={0} max={5} />
        <Live name="Experience" start={11250} max={99999} step={50} />
      </Section>
    ),
    Dense: () => (
      <Section title="Party">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {["Health", "Grit", "Determination", "Experience"].map((name, place) => (
            <Resource
              key={name}
              dense
              name={name}
              current={place * 40}
              min={0}
              max={120}
              step={1}
              onAdjust={() => {}}
              onSet={() => {}}
            />
          ))}
        </div>
      </Section>
    ),
    States: () => (
      <Section title="Combat">
        <Resource
          name="Health"
          current={7}
          min={0}
          max={20}
          step={1}
          estimated
          onAdjust={() => {}}
          onSet={() => {}}
        />
        <Resource
          name="Stress"
          current={2}
          min={0}
          max={6}
          step={1}
          readOnly
          onAdjust={() => {}}
          onSet={() => {}}
        />
      </Section>
    ),
  },
} satisfies Stories;

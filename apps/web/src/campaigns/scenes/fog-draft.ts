import { useState } from "react";
import { type Dab, type FogStroke, MOST_DABS } from "../../scenes/fog.ts";
import type { SceneChange } from "./scenes.ts";

export type FogDraft = ReturnType<typeof useFogDraft>;

/** What someone paints before it changes the fog. */
export function useFogDraft({
  change,
  zoom,
  fits,
  onSent,
}: {
  change: (change: SceneChange) => Promise<boolean>;
  zoom: number;
  fits: SceneChange["fits"];
  onSent: (mode: FogStroke["mode"]) => void;
}) {
  const [strokes, setStrokes] = useState<readonly (readonly Dab[])[]>([]);
  /** How far the brush reaches on the screen, in hundredths of the map's frame. */
  const [reach, setReach] = useState(8);
  const count = strokes.reduce((sum, dabs) => sum + dabs.length, 0);
  return {
    strokes,
    reach,
    setReach,
    /** How far it reaches on the map: closer up it draws finer. */
    brush: Math.max(0.001, Math.round((reach / 100 / zoom) * 10_000) / 10_000),
    room: MOST_DABS - count,
    add: (dabs: readonly Dab[]) => setStrokes((now) => [...now, dabs]),
    undo: () => setStrokes((now) => now.slice(0, -1)),
    clear: () => setStrokes([]),
    send(mode: FogStroke["mode"]) {
      const stroke = { mode, runs: strokes.flat() };
      void change({
        route: "POST /scenes/{sceneId}/fog-edits",
        body: { op: stroke },
        stroke,
        fits,
        onDone: () => {
          setStrokes([]);
          onSent(mode);
        },
      });
    },
  };
}

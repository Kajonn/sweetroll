import wasm from "@dimforge/rapier3d-deterministic/rapier_wasm3d_bg.wasm?url";
import { createDiceLaunch } from "@sweetroll/rules/dice";
import { useEffect, useState } from "react";
import { Button } from "../design/Button.tsx";
import type { Stories } from "../design/stories/story.ts";
import hullFile from "./hulls.bin?url";
import { readHulls } from "./hulls.ts";
import { startPhysics } from "./physics.ts";
import { startRapier } from "./rapier.ts";
import { REPLAYS, replay } from "./replay.ts";
import { SHAPES } from "./shapes.ts";
import { openStage } from "./stage.ts";

/** One die of each shape, thrown in another way with each tap. */
function Throw({ color }: { color: string }) {
  const [seed, setSeed] = useState(1);
  async function fall() {
    setSeed(seed + 1);
    const dice = SHAPES.map((sides) => ({ id: `d${sides}`, sides }));
    const launch = createDiceLaunch(dice.length, seed, new Date(0));
    const [compute, stage] = await Promise.all([startPhysics(), openStage()]);
    const recording = await compute({ dice, launch });
    if (recording) stage.show({ dice, color, recording, startsAt: performance.now() });
  }
  return <Button onClick={() => void fall()}>Throw them</Button>;
}

/** Says of each kept throw whether this browser computes it as it was computed before. */
function Replays() {
  const [found, setFound] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => {
    let wanted = true;
    (async () => {
      const hulls = readHulls(await (await fetch(hullFile)).arrayBuffer());
      const rapier = await startRapier(fetch(wasm));
      for (const one of REPLAYS) {
        const { digests, faces } = await replay(rapier, hulls, one);
        const isSame = JSON.stringify([digests, faces]) === JSON.stringify([one.digests, one.faces]);
        if (!wanted) return;
        setFound((before) => ({ ...before, [one.name]: isSame ? "the same" : "different" }));
      }
    })().catch((error: unknown) => setFound({ all: String(error) }));
    return () => {
      wanted = false;
    };
  }, []);
  return (
    <ul>
      {Object.entries(found).map(([name, how]) => (
        <li key={name}>
          {name}: {how}
        </li>
      ))}
    </ul>
  );
}

export default {
  title: "Dice",
  stories: {
    "Falling, light": () => <Throw color="#e8d9a0" />,
    "Falling, dark": () => <Throw color="#224b40" />,
    "As in every browser": () => <Replays />,
  },
} satisfies Stories;

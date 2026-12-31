import type { Stories } from "../design/stories/story.ts";
import type { FogStroke } from "./fog.ts";
import { SceneMap, Tokens } from "./SceneMap.tsx";

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#cbb78d"/><rect x="90" y="70" width="320" height="240" fill="none" stroke="#7c5d33" stroke-width="12"/><circle cx="640" cy="400" r="110" fill="#4f86a8"/></svg>',
)}`;
const FOG: FogStroke[] = [
  { mode: "reveal", runs: [{ x: 0.3, y: 0.4, r: 0.25 }] },
  { mode: "conceal", runs: [{ x: 0.4, y: 0.5, r: 0.08 }] },
];
const token = (label: string, x: number, y: number, size: number, unseen = false) => ({
  tokenId: label,
  label,
  x,
  y,
  size,
  unseen,
  picture: null,
});
const TOKENS = [
  token("Rowan the Grey, warden of the northern pass", 0.3, 0.3, 0.1),
  token("Goblin 2", 0.2, 0.6, 0.02),
  token("Lurker", 0.8, 0.7, 0.12, true),
];
const tokens = <Tokens label="On the map" tokens={TOKENS} />;

export default {
  title: "Scene",
  stories: {
    "In the small": () => (
      <SceneMap room="preview" picture={PICTURE} description="The old mill" fog={FOG}>
        {tokens}
      </SceneMap>
    ),
    "Closer, with something painted": () => (
      <SceneMap
        room="editor"
        picture={PICTURE}
        description="The old mill"
        fog={FOG}
        painted={[[{ x: 0.35, y: 0.55, r: 0.05 }]]}
        view={{ zoom: 2, x: 0.05, y: 0.1 }}
      >
        {tokens}
      </SceneMap>
    ),
    "On a display": () => (
      <SceneMap room="display" picture={PICTURE} description="The old mill">
        {tokens}
      </SceneMap>
    ),
    "Without its picture": () => (
      <SceneMap room="preview" picture="data:image/png;base64,AAAA" description="The old mill" fog={FOG}>
        {tokens}
      </SceneMap>
    ),
  },
} satisfies Stories;

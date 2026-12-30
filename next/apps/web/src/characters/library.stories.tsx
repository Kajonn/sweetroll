import type { CreationOptions, LibraryCharacter } from "@sweetroll/contracts";
import type { Stories } from "../design/stories/story.ts";
import { type Answers, Harness } from "../testing/harness.tsx";
import { Form } from "./Create.tsx";
import Library from "./Library.tsx";

const character = (name: string, more: Partial<LibraryCharacter> = {}): LibraryCharacter => ({
  characterId: name,
  name,
  systemName: "The Winter Trail and Its Many Lanterns",
  campaign: null,
  portraitFileId: null,
  revision: 1,
  lifecycle: "active",
  playable: true,
  rights: { manage: true, own: true },
  updatedAt: "2026-06-02T12:00:00.000Z",
  ...more,
});
const campaign = { campaignId: "g1", title: "The Ninth Gate at the End of the Northern Road" };

const library = (characters: readonly LibraryCharacter[]): Answers => ({
  "GET /characters/library": { characters, nextCursor: null },
});

const options: CreationOptions = {
  versionId: "v2",
  systemId: "s1",
  systemName: "Winter Trail",
  semanticVersion: "1.1.0",
  entities: [
    ["traveller", "Traveller"],
    ["hound", "Hound"],
  ].map(([id = "", label = ""]) => ({
    id,
    label,
    kind: "playable" as const,
    fields: [],
    presets: [{ id: "scout", label: "Scout of the lower marshes", description: "", values: {} }],
  })),
  extensions: [
    { extensionId: "x1", versionId: "x1v1", name: "Frost Pack", semanticVersion: "1.0.0" },
    { extensionId: "x2", versionId: "x2v1", name: "Lanterns and Long Nights", semanticVersion: "2.3.1" },
  ],
} as never;

const version = (versionId: string, semanticVersion: string) => ({
  versionId,
  systemId: "s1",
  systemName: "Winter Trail",
  semanticVersion,
  createdAt: "2026-06-02T12:00:00.000Z",
});

export default {
  title: "Character library",
  stories: {
    "In and out of campaigns": () => (
      <Harness
        answers={library([
          character("Bramble of the Lower Marshes and the Hollow Hills", { campaign }),
          character("Osric", { campaign, playable: false, rights: { manage: false, own: false } }),
          character("Rowan"),
        ])}
      >
        <Library />
      </Harness>
    ),
    "Nothing yet": () => (
      <Harness answers={library([])}>
        <Library />
      </Harness>
    ),
    "A new character with every choice": () => (
      <Harness
        answers={{
          "GET /characters/creation-versions": {
            versions: [version("v2", "1.1.0"), version("v1", "1.0.0")],
            nextCursor: null,
          },
        }}
      >
        <Form options={options} />
      </Harness>
    ),
  },
} satisfies Stories;

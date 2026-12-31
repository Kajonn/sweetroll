import { Button } from "./Button.tsx";
import { RollButton } from "./RollButton.tsx";
import { RollResult } from "./RollResult.tsx";
import { SyncStatus } from "./SyncStatus.tsx";
import type { Stories } from "./stories/story.ts";

export default {
  title: "Roll",
  stories: {
    Buttons: () => (
      <div style={{ display: "grid", gap: 8 }}>
        <RollButton name="Ability check" hint="Ability + modifier" onRoll={() => {}} onOptions={() => {}} />
        <RollButton name="Longsword: hit" onRoll={() => {}} busy />
        <RollButton name="Longsword: damage" onRoll={() => {}} disabled />
      </div>
    ),
    Results: () => (
      <>
        <RollResult
          name="Ability check"
          total={17}
          outcome="Success"
          dice={[{ face: "4", dropped: true }, { face: "15" }]}
          summary="+ 2"
          actions={<Button>Push</Button>}
          details={<p>The higher of two d20, plus the modifier of 2.</p>}
          onClose={() => {}}
        />
        <RollResult
          name="Read the omens"
          total={null}
          outcome="The Lantern and the Long Road"
          dice={[]}
          onClose={() => {}}
        />
      </>
    ),
    Status: () => (
      <>
        {(["loading", "saving", "pending", "saved", "confirming", "onlineOnly", "gone"] as const).map(
          (state) => (
            <SyncStatus key={state} state={state} />
          ),
        )}
        {(["review", "correction", "signIn", "storage"] as const).map((state) => (
          <SyncStatus key={state} state={state} onAct={() => {}} />
        ))}
      </>
    ),
  },
} satisfies Stories;

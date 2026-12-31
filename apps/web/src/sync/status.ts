import type { SyncState } from "../design/SyncStatus.tsx";
import { type CharacterRecord, inReview, unsent } from "./record.ts";

export type Condition = {
  readonly record: CharacterRecord;
  /** The server no longer shows this character to this account. */
  readonly gone: boolean;
  /** `none`: this browser stores nothing. `failed`: it stopped storing. */
  readonly storage: "ok" | "none" | "failed";
  readonly signIn: "ok" | "expired";
  /** `unknown`: a command was sent and no answer came. */
  readonly sending: "no" | "now" | "unknown";
};

/** The one line that says how a sheet stands with the server. The first that applies. */
export function syncState({ record, gone, storage, signIn, sending }: Condition): SyncState {
  if (gone) return "gone";
  if (storage === "failed") return "storage";
  if (record.play === undefined) return signIn === "expired" ? "signIn" : "loading";
  const review = inReview(record);
  if (review) return review.refused?.reason === "rejected" ? "correction" : "review";
  if (signIn === "expired") return "signIn";
  if (sending === "unknown") return "confirming";
  if (sending === "now") return "saving";
  if (unsent(record) > 0) return "pending";
  return storage === "none" ? "onlineOnly" : "saved";
}

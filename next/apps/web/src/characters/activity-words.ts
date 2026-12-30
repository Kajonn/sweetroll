import { outcomeText } from "../rolls/describe.ts";
import { formatNumber, texts } from "../i18n/texts.ts";
import type { ActivityEvent } from "./activity.ts";
import { actionTitle, namesOf, rollTitle, type View } from "./names.ts";

// The history of a character in sentences. The events carry IDs and numbers;
// the names come from the sheet, where it is known.

const t = texts("activityWords", {
  rolled: "{title}: {total}",
  pushed: "{title}, pushed: {total}",
  acted: "Used {title}",
  actedUnknown: "Used an action",
  fieldChanged: "{name} changed",
  up: "{name} went up",
  down: "{name} went down",
  changedBy: "{name}: {amount}",
  setTo: "{name} set to {current}",
  setMax: "Highest {name} set to {max}",
  setBoth: "{name} set to {current} of {max}",
  applied: "A roll applied to {name}: {amount}",
  added: "{name} added",
  changed: "{name} changed",
  removed: "{name} removed",
  aValue: "A value",
  anItem: "An item",
  renamed: "Renamed to {name}",
  character_created: "Created",
  character_duplicated: "Created as a copy of another character",
  character_archived: "Archived",
  character_recovered: "Recovered",
  character_ownership_transferred: "Handed over by its owner",
  character_campaign_created: "Created for the campaign",
  character_adopted: "Brought into the campaign",
  character_controllers_assigned: "Other players play it now",
  character_claimed: "Taken over by its player",
  character_returned: "Back from the campaign",
  system_version_upgraded: "Moved to newer rules",
  system_version_reverted: "Went back to the rules before",
  extension_added: "Extension added to the rules",
  extension_removed: "Extension taken out of the rules",
  extension_upgraded: "Extension moved to a newer version",
  extensions_changed: "The extensions of the campaign changed",
  other: "Something changed",
});

const PLAIN = [
  "character_created",
  "character_duplicated",
  "character_archived",
  "character_recovered",
  "character_ownership_transferred",
  "character_campaign_created",
  "character_adopted",
  "character_controllers_assigned",
  "character_claimed",
  "character_returned",
  "system_version_upgraded",
  "system_version_reverted",
  "extension_added",
  "extension_removed",
  "extension_upgraded",
  "extensions_changed",
] as const;

type Payload = Partial<{
  fieldId: string;
  resourceId: string;
  actionId: string;
  entryId: string;
  name: string;
  direction: string;
  delta: number;
  current: number;
  max: number;
}>;

const signed = (amount: number): string =>
  amount < 0 ? `\u2212${formatNumber(-amount)}` : `+${formatNumber(amount)}`;

/** What happened. Without the sheet a value or an action has no name. */
export function sentence(event: ActivityEvent, view?: View): string {
  const { kind, roll } = event;
  const payload = event.payload as Payload;
  if (roll !== undefined) {
    const title = view === undefined ? roll.output : rollTitle(view, event);
    const { cards } = roll.breakdown;
    const total = cards
      ? cards.drawn.map(({ label }) => label).join(", ")
      : [formatNumber(roll.total), outcomeText(roll)].filter(Boolean).join(" · ");
    // Without a name of its own a roll says itself what it came to.
    if (view === undefined && !cards) return title === "" ? total : title;
    return t(kind === "character_roll_pushed" ? "pushed" : "rolled", { title, total });
  }
  const name = nameOf(payload, view);
  const item = payload.name ?? t("anItem");
  switch (kind) {
    case "character_field_set":
      return t("fieldChanged", { name });
    case "character_resource_bumped":
      return t(payload.direction === "down" ? "down" : "up", { name });
    case "character_resource_adjusted":
      return t("changedBy", { name, amount: signed(payload.delta ?? 0) });
    case "character_resource_set": {
      const { current, max } = payload;
      if (current !== undefined && max !== undefined) return t("setBoth", { name, current, max });
      return max === undefined ? t("setTo", { name, current: current ?? 0 }) : t("setMax", { name, max });
    }
    case "character_roll_applied":
      return t("applied", { name, amount: signed(payload.delta ?? 0) });
    case "character_action_executed": {
      const title = view && actionTitle(view, payload.actionId ?? "", payload.entryId);
      return title === undefined ? t("actedUnknown") : t("acted", { title });
    }
    case "entry_added":
      return t("added", { name: item });
    case "entry_updated":
      return t("changed", { name: item });
    case "entry_removed":
      return t("removed", { name: item });
    case "character_renamed":
      return t("renamed", { name: payload.name ?? "" });
    default:
      return t(PLAIN.find((plain) => plain === kind) ?? "other");
  }
}

function nameOf({ fieldId, resourceId }: Payload, view: View | undefined): string {
  return (view && namesOf(view).get(fieldId ?? resourceId ?? "")) ?? t("aValue");
}

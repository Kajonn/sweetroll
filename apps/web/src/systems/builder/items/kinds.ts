import { texts } from "../../../i18n/texts.ts";
import type { ItemKind } from "../../document/items.ts";

export const ITEM_KINDS: readonly ItemKind[] = ["item", "spell", "talent", "effect"];

/** What one of a kind is called. */
export const itemKindName = texts("itemKinds", {
  item: "Item",
  spell: "Spell",
  talent: "Ability",
  effect: "Effect",
});

/** What several of a kind are called, and so the place that holds them. */
export const itemKindsName = texts("itemKindsMany", {
  item: "Items",
  spell: "Spells",
  talent: "Abilities",
  effect: "Effects",
});

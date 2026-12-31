import type { CampaignOverview } from "@sweetroll/contracts";
import { texts } from "../i18n/texts.ts";

const t = texts("people", {
  unnamed: "Someone without a name",
  sameName: "{name} ({number})",
  you: "You",
  gm: "GM",
  coGm: "Co-GM",
  player: "Player",
});

export type Person = CampaignOverview["people"][number];
type Known = Pick<CampaignOverview, "people" | "you">;

/** What someone is called. An account can be without a name. */
export const personName = (name: string | null | undefined): string => name?.trim() || t("unnamed");

const ROLES = { owner: "gm", co_gm: "coGm", player: "player" } as const;
export const roleName = (role: Person["role"]): string => t(ROLES[role]);

/** Everyone's name, where people who are called the same are told apart. */
export function namesOfAll(people: readonly Person[]): ReadonlyMap<string, string> {
  const names = people.map(({ name }) => personName(name));
  const seen = new Map<string, number>();
  return new Map(
    people.map(({ userId }, place) => {
      const name = names[place] ?? "";
      const number = (seen.get(name) ?? 0) + 1;
      seen.set(name, number);
      const isAlone = names.filter((other) => other === name).length === 1;
      return [userId, isAlone ? name : t("sameName", { name, number })];
    }),
  );
}

/** The name of someone in the campaign, or "You". Whoever left has none here. */
export const nameIn = ({ people, you }: Known, userId: string): string =>
  userId === you.userId ? t("you") : (namesOfAll(people).get(userId) ?? t("unnamed"));

export const isGm = ({ role }: Pick<Person, "role">): boolean => role !== "player";

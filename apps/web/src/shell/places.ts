import { CircleUser, Drama, LibraryBig, type LucideIcon, Swords } from "lucide-react";
import { texts } from "../i18n/texts.ts";
import { deviceSetting } from "../session/device.ts";

const t = texts("places", {
  characters: "Characters",
  campaigns: "Campaigns",
  systems: "Systems",
  account: "Account",
});

export const PLACES: readonly { path: string; name: () => string; icon: LucideIcon }[] = [
  { path: "/characters", name: () => t("characters"), icon: Drama },
  { path: "/campaigns", name: () => t("campaigns"), icon: Swords },
  { path: "/systems", name: () => t("systems"), icon: LibraryBig },
  { path: "/account", name: () => t("account"), icon: CircleUser },
];

export const isWithin = (path: string, place: string): boolean =>
  path === place || path.startsWith(`${place}/`);

/** Where someone was last, which is where the app opens. */
export const lastPath = deviceSetting("sweetroll.last");

export const startPath = (last: string | null): string =>
  last !== null && PLACES.some(({ path }) => isWithin(last.split("?")[0] ?? "", path)) ? last : "/characters";

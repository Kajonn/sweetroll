import type { Roll } from "@sweetroll/contracts";
import { texts } from "../i18n/texts.ts";

const t = texts("audience", {
  campaign: "Everyone in the campaign",
  gm_only: "GM only",
  owner_only: "Only you",
});

export type Audience = Roll["audience"];
export const AUDIENCES: readonly Audience[] = ["campaign", "gm_only", "owner_only"];
export const audienceName = (audience: Audience): string => t(audience);

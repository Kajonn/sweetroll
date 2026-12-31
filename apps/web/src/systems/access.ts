import type { Access } from "@sweetroll/contracts";
import { texts } from "../i18n/texts.ts";

const t = texts("access", {
  private: "Only you",
  link: "Anyone with the link",
  public: "Everyone",
});

export const ACCESS: readonly Access[] = ["private", "link", "public"];
export const accessName = (access: Access): string => t(access);

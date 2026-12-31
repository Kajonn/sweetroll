import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { buttonLook, iconButtonLook, type Look } from "../design/Button.tsx";

/** Draws a link to an address of the app, for the components that ask for one. */
export const linkTo =
  (href: string) =>
  (content: ReactNode, look?: string | boolean): ReactNode => (
    <Link
      href={href}
      {...(typeof look === "string" ? { className: look } : { "aria-current": look ? "page" : undefined })}
    >
      {content}
    </Link>
  );

/** Leads to another screen with a picture alone, where there is no room for words. */
export function IconLink({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  return (
    <Link href={to} className={iconButtonLook("quiet")} aria-label={label} title={label}>
      <Icon size={20} aria-hidden />
    </Link>
  );
}

/** Leads to another screen, and is as easy to hit as a button. */
export function LinkButton({
  to,
  look = "plain",
  icon: Icon,
  children,
}: {
  to: string;
  look?: Look;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Link href={to} className={buttonLook(look)}>
      {Icon && <Icon size={20} aria-hidden />}
      <span>{children}</span>
    </Link>
  );
}

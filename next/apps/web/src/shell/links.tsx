import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { buttonLook, type Look } from "../design/Button.tsx";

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

import type { ReactNode } from "react";
import { Link } from "wouter";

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

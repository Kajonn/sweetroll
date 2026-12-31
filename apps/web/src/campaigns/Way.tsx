import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Row } from "../design/List.tsx";
import { linkTo } from "../shell/links.tsx";

/** Leads to one part of the campaign, and says how much is there. */
export const Way = ({
  icon: Icon,
  to,
  title,
  detail,
  mark,
}: {
  icon: LucideIcon;
  to: string;
  title: string;
  detail: string;
  mark?: ReactNode;
}) => (
  <Row title={title} detail={detail} before={<Icon size={22} aria-hidden />} open={linkTo(to)} mark={mark} />
);

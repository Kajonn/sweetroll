import { type ComponentProps, type ReactNode, useEffect } from "react";
import { PageHead } from "../design/Frame.tsx";
import { Placeholder } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";

const t = texts("screen", { document: "{title} – Sweetroll", loading: "Loading" });

/** One screen: its head, and its name in the browser's tab and history. */
export function Screen({ children, ...head }: ComponentProps<typeof PageHead> & { children: ReactNode }) {
  useEffect(() => {
    document.title = t("document", { title: head.title });
  }, [head.title]);
  return (
    <>
      <PageHead {...head} />
      {children}
    </>
  );
}

export const Loading = () => <Placeholder label={t("loading")} lines={4} />;

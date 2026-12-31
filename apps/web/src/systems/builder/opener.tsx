import type { ReactNode } from "react";

/** Makes the text of a row a button that opens the row in place. */
export const opener =
  ({ open, onToggle }: { open: boolean; onToggle: () => void }) =>
  (content: ReactNode, className: string) => (
    <button type="button" className={className} aria-expanded={open} onClick={onToggle}>
      {content}
    </button>
  );

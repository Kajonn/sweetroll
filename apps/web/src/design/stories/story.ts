import type { ReactNode } from "react";

/** How one component looks in each of its states. The checks draw every story at three widths. */
export type Stories = {
  title: string;
  /** The story is a whole screen and brings its own edges. */
  screen?: true;
  stories: Readonly<Record<string, () => ReactNode>>;
};

export type StoryBook = {
  names: readonly string[];
  /** Draws one story, and is done when the browser has. */
  show: (name: string, theme: "light" | "dark") => Promise<void>;
};

declare global {
  interface Window {
    storyBook?: StoryBook;
  }
}

import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../base.css";
import styles from "./main.module.css";
import type { Stories } from "./story.ts";

// Without a name in the address this page lists the stories. The checks draw
// them one after the other without loading the page again.

const files = import.meta.glob<{ default: Stories }>("../../**/*.stories.tsx", { eager: true });
const stories = new Map<string, { draw: () => ReactNode; screen: true | undefined }>(
  Object.values(files).flatMap(({ default: { title, screen, stories } }) =>
    Object.entries(stories).map(([name, draw]) => [`${title}/${name}`, { draw, screen }] as const),
  ),
);

const root = createRoot(document.getElementById("root") as HTMLElement);

function Story({ name }: { name: string }) {
  const story = stories.get(name);
  if (story === undefined) throw new Error(`There is no story "${name}".`);
  const Draw = story.draw;
  return story.screen ? (
    <Draw />
  ) : (
    <main className={styles.story}>
      <h1>{name}</h1>
      <Draw />
    </main>
  );
}

function Index() {
  return (
    <main className={styles.story}>
      <h1>Design stories</h1>
      <ul className={styles.index}>
        {[...stories.keys()].map((name) => (
          <li key={name}>
            <a href={`?story=${encodeURIComponent(name)}`}>{name}</a>{" "}
            <a href={`?story=${encodeURIComponent(name)}&theme=dark`}>dark</a>
          </li>
        ))}
      </ul>
    </main>
  );
}

const drawn = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

window.storyBook = {
  names: [...stories.keys()],
  async show(name, theme) {
    document.documentElement.dataset.theme = theme;
    flushSync(() =>
      root.render(
        <StrictMode>
          <Story key={name} name={name} />
        </StrictMode>,
      ),
    );
    await drawn();
  },
};

const asked = new URLSearchParams(location.search);
const name = asked.get("story");
if (name === null) root.render(<Index />);
else void window.storyBook.show(name, asked.get("theme") === "dark" ? "dark" : "light");

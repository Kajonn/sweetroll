import { Component, type ReactNode } from "react";
import { Button } from "../design/Button.tsx";
import { Empty } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";

const t = texts("boundary", {
  title: "This screen stopped working",
  text: "Nothing that was saved is lost. Load the page again to go on.",
  reload: "Load again",
});

type Props = { at: string; children: ReactNode };
type State = { at: string; failed: boolean };

/** Keeps a fault in one screen from taking the places with it. Another `at` is another try. */
export class Boundary extends Component<Props, State> {
  override state: State = { at: this.props.at, failed: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps({ at }: Props, state: State): State | null {
    return at === state.at ? null : { at, failed: false };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <Empty title={t("title")} action={<Button onClick={() => location.reload()}>{t("reload")}</Button>}>
        {t("text")}
      </Empty>
    );
  }
}

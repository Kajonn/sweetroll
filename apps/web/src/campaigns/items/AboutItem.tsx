import type { CampaignTemplate, Proposal } from "@sweetroll/contracts";
import { ZoomIn } from "lucide-react";
import { useState } from "react";
import { Button } from "../../design/Button.tsx";
import { Group } from "../../design/Frame.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { Portrait, Section } from "../../design/Surface.tsx";
import { texts } from "../../i18n/texts.ts";
import pictures from "../../pictures/pictures.module.css";
import styles from "../notes/note.module.css";
import { pictureOf } from "./items.ts";

const t = texts("aboutItem", {
  description: "Description",
  notes: "Notes",
  noWords: "Nothing is written about it.",
  look: "Look at the picture",
  picture: "Picture of {name}",
});

/** What is written about an item, with its picture. */
export function AboutItem({ of }: { of: CampaignTemplate | Proposal }) {
  const [looks, setLooks] = useState(false);
  const { name, description, notes } = of.content;
  return (
    <>
      {of.image && (
        <Group>
          <Portrait name={name} src={pictureOf(of, "small")} description={of.image.description} size="l" />
          <Button icon={ZoomIn} onClick={() => setLooks(true)}>
            {t("look")}
          </Button>
        </Group>
      )}
      {!description && !notes && <p>{t("noWords")}</p>}
      {description && (
        <Section title={t("description")}>
          <p className={styles.text}>{description}</p>
        </Section>
      )}
      {notes && (
        <Section title={t("notes")}>
          <p className={styles.text}>{notes}</p>
        </Section>
      )}
      <Dialog title={t("picture", { name })} open={looks} onClose={() => setLooks(false)}>
        <img className={pictures.whole} src={pictureOf(of, "whole")} alt={of.image?.description ?? ""} />
      </Dialog>
    </>
  );
}

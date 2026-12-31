import type { CharacterCompositionCheck } from "@sweetroll/contracts";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { findEntry } from "../sync/subject.ts";
import { namesOf } from "../characters/names.ts";
import type { View } from "../characters/titles.ts";
import styles from "./composition.module.css";
import { readable } from "./readable.ts";

const t = texts("rulesReport", {
  ok: "The character fits these rules",
  same: "All its values stay as they are.",
  blocked: "The character does not fit these rules",
  blockedText: "Nothing was changed.",
  added: "New values: {names}",
  dropped: "These values go away: {names}",
  itemNew: "{item}: the rules have other values for {names}",
  itemKept: "{item}: your own values stay for {names}",
  itemAdded: "{item}: new values {names}",
  itemDropped: "{item}: these values go away: {names}",
  itemPicture: "{item}: another picture",
  others: {
    one: "{count} other change to the rules does not touch this character.",
    other: "{count} other changes to the rules do not touch this character.",
  },
});

export type ChangeReport = CharacterCompositionCheck["report"];

/** What a change of rules does to a character, in words. Without its sheet they are the words of the rules. */
export function linesOf(report: ChangeReport, view?: View): string[] {
  const labels = view ? namesOf(view) : new Map<string, string>();
  const names = (ids: readonly string[]) => ids.map((id) => labels.get(id) ?? readable(id)).join(", ");
  const { addedFields, droppedFields, changedEntries, validations } = report;
  return [
    ...(droppedFields.length > 0 ? [t("dropped", { names: names(droppedFields) })] : []),
    ...(addedFields.length > 0 ? [t("added", { names: names(addedFields) })] : []),
    ...changedEntries.flatMap((entry) => {
      const item = (view && findEntry(view, entry.entryId)?.label) ?? readable(entry.templateId);
      const own = (ids: readonly string[]) => ids.map(readable).join(", ");
      return [
        entry.droppedFields.length > 0 && t("itemDropped", { item, names: own(entry.droppedFields) }),
        entry.updatedFields.length > 0 && t("itemNew", { item, names: own(entry.updatedFields) }),
        entry.keptFields.length > 0 && t("itemKept", { item, names: own(entry.keptFields) }),
        entry.addedFields.length > 0 && t("itemAdded", { item, names: own(entry.addedFields) }),
        entry.imageUpdated && t("itemPicture", { item }),
      ].filter((line) => line !== false);
    }),
    ...validations.map(({ message }) => message),
  ];
}

export function Report({ report, view }: { report: ChangeReport; view: View }) {
  const lines = report.ok ? linesOf(report, view) : report.blockers.map(({ message }) => message);
  const others = report.packageFindings.filter(({ affectsCharacter }) => !affectsCharacter).length;
  return (
    <>
      <Notice
        tone={report.ok ? "ok" : "warn"}
        icon={report.ok ? CircleCheck : TriangleAlert}
        title={t(report.ok ? "ok" : "blocked")}
      >
        {report.ok ? lines.length === 0 && t("same") : t("blockedText")}
      </Notice>
      <Lines of={lines} />
      {others > 0 && <p className={styles.quiet}>{t("others", { count: others })}</p>}
    </>
  );
}

/** Points about one thing, or nothing when there are none. */
export function Lines({ of }: { of: readonly string[] }) {
  if (of.length === 0) return null;
  return (
    <ul className={styles.points}>
      {of.map((line, place) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two lines can be the same, and the list never changes.
        <li key={place}>{line}</li>
      ))}
    </ul>
  );
}

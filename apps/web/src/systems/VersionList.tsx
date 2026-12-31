import { EllipsisVertical, Undo2 } from "lucide-react";
import { useState } from "react";
import type { QueryKey } from "@tanstack/react-query";
import { useUpdate } from "../api/change.ts";
import { Ago } from "../design/Ago.tsx";
import { Button } from "../design/Button.tsx";
import { List, Row } from "../design/List.tsx";
import { Dialog, Menu, type MenuItem } from "../design/Overlay.tsx";
import { Badge } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { DebugOnly } from "../session/debug.tsx";
import { Problem } from "../shell/Problem.tsx";
import { RULES_TO_CHOOSE } from "./data.ts";
import styles from "./systems.module.css";

const t = texts("versionList", {
  label: "Versions, the newest first",
  more: "More for version {version}",
  version: "Version {version}",
  withdrawn: "Withdrawn",
  withdraw: "Withdraw",
  withdrawSure: "Withdraw version {version}?",
  withdrawText:
    "Nobody can choose it for something new. What is on it already keeps working. This cannot be undone.",
  keep: "Keep it",
});

type Version = {
  readonly versionId: string;
  readonly semanticVersion: string;
  readonly releaseNotes: string;
  readonly lifecycle: "published" | "deprecated";
  readonly checksum: string;
  readonly createdAt: string;
};

/** The published versions of a system or an extension, with what was new in each. */
export function VersionList<One extends Version>({
  versions,
  itemsFor,
  touches,
}: {
  versions: readonly One[];
  itemsFor?: (version: One) => MenuItem[];
  touches: readonly QueryKey[];
}) {
  const [asked, setAsked] = useState<One>();
  const withdraw = useUpdate("PATCH /system-versions/{versionId}", {
    touches: [...touches, RULES_TO_CHOOSE],
    onDone: () => setAsked(undefined),
  });
  return (
    <>
      <List label={t("label")}>
        {versions.map((one) => {
          const { versionId, semanticVersion: version, releaseNotes, lifecycle, checksum, createdAt } = one;
          const items = [
            ...(itemsFor?.(one) ?? []),
            ...(lifecycle === "published"
              ? [{ label: t("withdraw"), icon: Undo2, danger: true, onSelect: () => setAsked(one) }]
              : []),
          ];
          return (
            <Row
              key={versionId}
              title={t("version", { version })}
              detail={<Ago at={createdAt} />}
              mark={lifecycle === "deprecated" && <Badge>{t("withdrawn")}</Badge>}
              after={
                items.length > 0 && (
                  <Menu label={t("more", { version })} icon={EllipsisVertical} items={items} />
                )
              }
            >
              {releaseNotes !== "" && <p className={styles.notes}>{releaseNotes}</p>}
              <DebugOnly>
                <p>
                  <code>{versionId}</code> <code>{checksum}</code>
                </p>
              </DebugOnly>
            </Row>
          );
        })}
      </List>
      <Dialog
        title={t("withdrawSure", { version: asked?.semanticVersion ?? "" })}
        open={asked !== undefined}
        onClose={() => {
          setAsked(undefined);
          withdraw.reset();
        }}
        actions={
          <>
            <Button onClick={() => setAsked(undefined)}>{t("keep")}</Button>
            <Button
              look="danger"
              busy={withdraw.isPending}
              onClick={() =>
                asked &&
                withdraw.mutate({
                  params: { versionId: asked.versionId },
                  body: { lifecycle: "deprecated" },
                })
              }
            >
              {t("withdraw")}
            </Button>
          </>
        }
      >
        <p>{t("withdrawText")}</p>
        {withdraw.error && <Problem error={withdraw.error} />}
      </Dialog>
    </>
  );
}

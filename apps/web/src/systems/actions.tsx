import type { System } from "@sweetroll/contracts";
import { Archive, ArchiveRestore, Blocks, GitCommitVertical, Trash2, Undo2, Users } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { useUpdate } from "../api/change.ts";
import { Button } from "../design/Button.tsx";
import { Dialog, type MenuItem } from "../design/Overlay.tsx";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";
import { Part, page } from "../shell/pages.ts";
import { Problem } from "../shell/Problem.tsx";
import { extensionKey, extensionsKey, RULES_TO_CHOOSE, SYSTEMS, systemKey } from "./data.ts";
import type { Shared } from "./Sharing.tsx";

const t = texts("systemActions", {
  versions: "Versions",
  extensions: "Extensions",
  share: "Share",
  archive: "Archive",
  recover: "Recover",
  delete: "Delete",
  archived: "{name} is archived",
  archivedText: "Characters on it can still be played. Nobody can make new ones.",
  archivedExtension: "What uses it keeps it. Nobody can add it to anything else.",
  recovered: "{name} is back with your systems",
  recoveredExtension: "{name} can be used again",
  deleted: "{name} is deleted",
  undo: "Undo",
  deleteSure: "Delete {name}?",
  deleteText:
    "The draft and all versions are deleted, and this cannot be undone. A system that characters, campaigns or extensions use can only be archived.",
  deleteExtension:
    "The draft and all versions are deleted, and this cannot be undone. An extension that characters or campaigns use can only be archived.",
  keep: "Keep it",
});

type SharingProps = { shared: Shared | undefined; isExtension?: boolean; onClose: () => void };
const SHARING = page<SharingProps>(() => import("./Sharing.tsx"));

type Known = Pick<System, "systemId" | "name" | "access" | "lifecycle">;

/**
 * What can be done with a system as a whole, in the list and while it is
 * edited. An extension is asked for by the same address, with an ID of its own.
 */
export function useSystemActions({
  onDeleted,
  extensionOf,
}: {
  onDeleted?: () => void;
  /** The system that the extensions belong to, when it is about those. */
  extensionOf?: string;
} = {}) {
  const [, navigate] = useLocation();
  const [sharing, setSharing] = useState<Known>();
  const [deleting, setDeleting] = useState<Known>();
  const [last, setLast] = useState<{ what: "archived" | "recovered" | "deleted"; system: Known }>();
  const [changed, setChanged] = useState("");
  const isExtension = extensionOf !== undefined;
  const list = isExtension ? extensionsKey(extensionOf) : SYSTEMS;
  const one = isExtension ? extensionKey(changed) : systemKey(changed);
  const update = useUpdate("PATCH /systems/{systemId}", { touches: [list, one, RULES_TO_CHOOSE] });
  const remove = useUpdate("DELETE /systems/{systemId}", { touches: [list, RULES_TO_CHOOSE] });

  const move = (system: Known, lifecycle: System["lifecycle"]) => {
    setLast(undefined);
    setChanged(system.systemId);
    update.mutate(
      { params: { systemId: system.systemId }, body: { lifecycle } },
      {
        onSuccess: () => setLast({ what: lifecycle === "archived" ? "archived" : "recovered", system }),
      },
    );
  };
  const itemsFor = (system: Known): MenuItem[] => {
    const home = isExtension
      ? `/systems/${extensionOf}/extensions/${system.systemId}`
      : `/systems/${system.systemId}`;
    const open = (view: string) => () => navigate(`${home}/${view}`);
    const active = system.lifecycle === "active";
    return [
      { label: t("versions"), icon: GitCommitVertical, onSelect: open("versions") },
      ...(active
        ? [
            ...(isExtension ? [] : [{ label: t("extensions"), icon: Blocks, onSelect: open("extensions") }]),
            { label: t("share"), icon: Users, onSelect: () => setSharing(system) },
            { label: t("archive"), icon: Archive, onSelect: () => move(system, "archived") },
          ]
        : [{ label: t("recover"), icon: ArchiveRestore, onSelect: () => move(system, "active") }]),
      { label: t("delete"), icon: Trash2, danger: true, onSelect: () => setDeleting(system) },
    ];
  };
  const confirmed = (system: Known) =>
    remove.mutate(
      { params: { systemId: system.systemId } },
      {
        onSuccess: () => {
          setDeleting(undefined);
          setLast({ what: "deleted", system });
          onDeleted?.();
        },
      },
    );
  const undo = last?.what === "archived" ? "active" : last?.what === "recovered" ? "archived" : undefined;
  return {
    itemsFor,
    recover: (system: Known) => move(system, "active"),
    /** What came of it, and the questions that are asked first. */
    around: (
      <>
        {update.error && <Problem error={update.error} />}
        {last && (
          <Notice
            tone="ok"
            title={t(isExtension && last.what === "recovered" ? "recoveredExtension" : last.what, {
              name: last.system.name,
            })}
            action={
              undo && (
                <Button icon={Undo2} onClick={() => move(last.system, undo)}>
                  {t("undo")}
                </Button>
              )
            }
          >
            {last.what === "archived" && t(isExtension ? "archivedExtension" : "archivedText")}
          </Notice>
        )}
        <Part
          page={SHARING}
          shared={sharing}
          isExtension={isExtension}
          onClose={() => setSharing(undefined)}
        />
        <Dialog
          title={t("deleteSure", { name: deleting?.name ?? "" })}
          open={deleting !== undefined}
          onClose={() => {
            setDeleting(undefined);
            remove.reset();
          }}
          actions={
            <>
              <Button onClick={() => setDeleting(undefined)}>{t("keep")}</Button>
              <Button look="danger" busy={remove.isPending} onClick={() => deleting && confirmed(deleting)}>
                {t("delete")}
              </Button>
            </>
          }
        >
          <p>{t(isExtension ? "deleteExtension" : "deleteText")}</p>
          {remove.error && <Problem error={remove.error} />}
        </Dialog>
      </>
    ),
  };
}

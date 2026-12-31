import type { Composition, CompositionOptions, VersionChoice } from "@sweetroll/contracts";

// What someone can do about the rules of a character: one change at a time,
// or back to the rules before the last one.

export type Choice = {
  readonly key: string;
  readonly what: "back" | "version" | "upgrade" | "add" | "remove";
  /** The extension, or for going back the rules before. */
  readonly name: string;
  readonly version?: VersionChoice;
  readonly target: Composition;
};

type Description = CompositionOptions["current"];

const targetOf = ({ systemVersion, extensions }: Description): Composition => ({
  systemVersionId: systemVersion.versionId,
  extensions: extensions.map(({ extensionId, version }) => ({ extensionId, versionId: version.versionId })),
});

/** Rules in words: the version of the system, and each extension with its own. */
export const nameOf = ({ systemVersion, extensions }: Description, systemName: string): string =>
  [
    `${systemName} ${systemVersion.semanticVersion}`,
    ...extensions.map(({ name, version }) => `${name} ${version.semanticVersion}`),
  ].join(" \u00b7 ");

export function choicesOf(
  { current, revertTo, systemUpgrades, available }: CompositionOptions,
  systemName: string,
): Choice[] {
  const now = targetOf(current);
  const others = (extensionId: string) => now.extensions.filter((own) => own.extensionId !== extensionId);
  return [
    ...systemUpgrades.map(
      (version): Choice => ({
        key: version.versionId,
        what: "version",
        name: systemName,
        version,
        target: { ...now, systemVersionId: version.versionId },
      }),
    ),
    ...current.extensions.flatMap(({ extensionId, name, upgrades }) =>
      upgrades.map(
        (version): Choice => ({
          key: version.versionId,
          what: "upgrade",
          name,
          version,
          target: {
            ...now,
            extensions: now.extensions.map((own) =>
              own.extensionId === extensionId ? { extensionId, versionId: version.versionId } : own,
            ),
          },
        }),
      ),
    ),
    ...available.map(
      ({ extensionId, name, version }): Choice => ({
        key: `add ${extensionId}`,
        what: "add",
        name,
        version,
        target: { ...now, extensions: [...now.extensions, { extensionId, versionId: version.versionId }] },
      }),
    ),
    ...current.extensions.map(
      ({ extensionId, name }): Choice => ({
        key: `remove ${extensionId}`,
        what: "remove",
        name,
        target: { ...now, extensions: others(extensionId) },
      }),
    ),
    ...(revertTo === null
      ? []
      : [
          {
            key: "back",
            what: "back" as const,
            name: nameOf(revertTo, systemName),
            target: targetOf(revertTo),
          },
        ]),
  ];
}

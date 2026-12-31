// Which modules come in one file. Many small files are larger together than
// one, and over HTTP/1.1 they stand in each other's way: a browser asks for
// six things at a time. A module that no group names gets a file with the
// others that the same screens need.

type Group = { name: string; tags?: ["$initial"]; test?: RegExp; minShareCount?: number };

/** A module goes to the first group that wants it, and brings along what it needs that is still free. */
const GROUPS: readonly Group[] = [
  { name: "start", tags: ["$initial"] },
  // What most screens share, and what most screens of a campaign share.
  { name: "shared", test: /^(?!.*\/src\/campaigns\/)/, minShareCount: 10 },
  // Otherwise the list of scenes comes along wherever its icons are used.
  { name: "monitors", test: /\/icons\/monitor-/ },
  { name: "campaign", test: /\/src\/campaigns\//, minShareCount: 8 },
  // The character sheet, which has to open fast. These follow who else needs
  // them, from the most screens to the fewest, so that nobody loads much too much.
  { name: "little", test: /\/(design\/SystemLook|session\/debug)\.|\/icons\/(check|pencil)\./ },
  { name: "values", test: /\/(fields\/values|characters\/sheet\/entries)\./ },
  { name: "field", test: /\/fields\/ValueField\./ },
  {
    name: "characters",
    test: /\/(sync\/stored-read|pictures\/pictures|characters\/titles|rolls\/outcome)\./,
  },
  {
    name: "status",
    test: /\/design\/(SyncStatus|Views|use-wide)\.|\/icons\/(cloud-exclamation-point|cloud-upload|dices|loader-circle)\./,
  },
  {
    name: "play",
    test: /\/characters\/sheet\/(ResourceBlock|Actions|Validations|LastResult|Tray|SheetContext|sheet\.module|actions|dialogs|result)\.|\/design\/(RollButton|Resource)\.|\/icons\/(chevron-down|layers|circle-exclamation-point|minus|settings-2|shuffle)\./,
  },
  {
    name: "sheet",
    test: /\/characters\/(sheet\/(SheetSection|Fields|layout|AddEntry|Slot)|templates)\./,
  },
];

export const groups = GROUPS.map((group, at) => ({ ...group, priority: GROUPS.length - at }));

/** Gives a document to the browser to save, under a name that every system takes. */
export function saveFile(document: object, name: string): void {
  const blob = new Blob([JSON.stringify(document, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(window.document.createElement("a"), { href: url, download: fileName(name) });
  link.click();
  // The browser reads the address after this function is done.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const fileName = (name: string): string => {
  const plain = name
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 80);
  return `${plain || "export"}.json`;
};

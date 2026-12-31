/** Words for an ID that the rules give no name for, such as `max_load`. */
export function readable(id: string): string {
  const words = id.replaceAll("_", " ").trim();
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}

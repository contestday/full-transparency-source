/**
 * A report's title as a file name: kept as typed (capitals and spaces too),
 * with only the characters Windows, macOS and phones refuse taken out.
 */
export function titleFileName(title: string, ext: string, fallback = "report"): string {
  const name = title
    .replace(/[\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 120)
    .trim();
  return `${name || fallback}.${ext}`;
}

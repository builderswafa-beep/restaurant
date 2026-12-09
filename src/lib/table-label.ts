/** "Table 2" for a table labelled "2" or "Table 2" (never "Table Table 2"). */
export function tableTitle(label: string): string {
  const name = label.trim().replace(/^table\s*/i, "");
  return name ? `Table ${name}` : label.trim();
}

/** Short badge text: "2" for "Table 2", first three characters for longer names. */
export function tableShort(label: string): string {
  const name = label.trim().replace(/^table\s*/i, "") || label.trim();
  return name.length <= 4 ? name : name.slice(0, 3);
}

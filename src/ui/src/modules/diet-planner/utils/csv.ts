/** A value as one cell of a CSV file. */
export function csvCell(value: string): string {
  return /[",;\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** A name somebody typed. Spreadsheets read some first characters as the start of a formula; `'` marks it as text. */
export function csvText(value: string): string {
  return csvCell(/^(\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(value) ? `'${value}` : value);
}

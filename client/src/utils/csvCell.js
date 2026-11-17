// Keep the human-viewed spreadsheet export policy aligned with backend/spreadsheet.
export function escapeCsvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)) text = '\t' + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

// Human-viewed CSV policy: force formula-leading cells to text in spreadsheet apps.
// Programmatic consumers should use a typed API/XLSX rather than strip this prefix.
function escapeCsvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)) text = '\t' + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
module.exports = { escapeCsvCell };

export function isImageExportColumn(key: string) {
  return /(^|_)(image|images)(_|$)/i.test(key.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/^custom:/, ""));
}

const isImageData = (value: unknown) => typeof value === "string" && /data:image\/[^;,]+;base64,/i.test(value);

export function sanitizeExcelCell(value: unknown): string | number | boolean {
  if (value == null || isImageData(value)) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = typeof value === "object"
    ? JSON.stringify(value, (key, item) => isImageExportColumn(key) || isImageData(item) ? undefined : item) ?? ""
    : String(value);
  return text.length > 32700 ? text.slice(0, 32700) + "... [truncated]" : text;
}

export function buildExcelExportData<Row>(
  rows: Row[],
  columns: string[],
  label: (key: string) => string,
  value: (row: Row, key: string) => unknown,
) {
  const selected = columns.filter((key) => !isImageExportColumn(key) && !["action", "sourceRecord", "sourceSystem"].includes(key));
  const headers = selected.map((key) => String(sanitizeExcelCell(label(key))));
  return {
    headers,
    data: rows.map((row) => Object.fromEntries(selected.map((key, index) => [headers[index], sanitizeExcelCell(value(row, key))]))),
  };
}

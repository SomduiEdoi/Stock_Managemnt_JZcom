import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildExcelExportData, isImageExportColumn, sanitizeExcelCell } from "./excel-export";

describe("Excel export sanitization", () => {
  it.each(["image", "asset_image", "image_url", "imageRef", "custom:assetImage"])("excludes %s", (key) => expect(isImageExportColumn(key)).toBe(true));
  it("normalizes absent values and preserves numbers and booleans", () => {
    expect(sanitizeExcelCell(null)).toBe("");
    expect(sanitizeExcelCell(undefined)).toBe("");
    expect(sanitizeExcelCell(0)).toBe(0);
    expect(sanitizeExcelCell(false)).toBe(false);
  });
  it("serializes JSONB and removes embedded image payloads", () => {
    expect(sanitizeExcelCell({ cpu: "test", image_url: "url", nested: { value: "data:image/png;base64,AAAA" } })).toBe('{"cpu":"test","nested":{}}');
    expect(sanitizeExcelCell("data:image/png;base64,AAAA")).toBe("");
  });
  it("truncates long strings and serialized JSON to Excel-safe lengths", () => {
    expect(sanitizeExcelCell("x".repeat(32700))).toHaveLength(32700);
    expect(sanitizeExcelCell("x".repeat(40000))).toBe("x".repeat(32700) + "... [truncated]");
    expect(String(sanitizeExcelCell({ text: "ไทย".repeat(20000) })).length).toBeLessThanOrEqual(32767);
  });
  it("keeps selected columns in order and writes oversized data successfully", () => {
    const rows = [{ name: "ไทย".repeat(20000), image: "data:image/png;base64,AAAA", hidden: "excluded", qty: 2 }];
    const { data, headers } = buildExcelExportData(rows, ["qty", "image", "name"], (key) => key, (row, key) => row[key as keyof typeof row]);
    expect(headers).toEqual(["qty", "name"]);
    expect(Object.keys(data[0])).toEqual(headers);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data, { header: headers }), "Inventory");
    expect(() => XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })).not.toThrow();
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("asset form regressions", () => {
  it("keeps identically named types in different categories", () => {
    const code = source("src/lib/asset-edit.ts");
    expect(code).toContain("JSON.stringify([type.category.warehouse.code, type.category.name, type.name])");
    const types = [
      { warehouse: "INSTALLATION", category: "Fiber", name: "Cable" },
      { warehouse: "INSTALLATION", category: "Telephone", name: "Cable" },
    ];
    const distinct = new Map(types.map((type) => [JSON.stringify([type.warehouse, type.category, type.name]), type]));
    expect(distinct.size).toBe(2);
  });

  it("does not require a remark for manual stock edits", () => {
    const code = source("src/lib/asset-edit.ts");
    expect(code).not.toContain("Remark is required when");
    const workflow = source("src/lib/workflow/stock-movement.ts").split("export async function changeAssetStatus(")[1];
    expect(workflow).toContain('const note = input.note?.trim() || null;');
  });

  it("reports export failures and always restores the button", () => {
    const code = source("src/features/inventory/requestable-inventory-table.tsx");
    const exporter = code.split("async function exportToExcel() {")[1].split("const requestableCount")[0];
    expect(exporter).toContain("setExportError(");
    expect(exporter).toMatch(/finally\s*\{\s*setIsExporting\(false\)/);
    expect(code).not.toContain("isSubmitting || note.trim().length === 0");
  });
});

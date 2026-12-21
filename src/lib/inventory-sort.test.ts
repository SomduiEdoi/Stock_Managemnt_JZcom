import { describe, expect, it } from "vitest";
import { buildInventorySortHref, inventorySortKeys, parseInventorySortBy, sortInventoryRows, type InventorySortBy } from "./inventory-sort";

function asset(id: string, value: string | null = id) {
  return {
    id, status: "READY" as const, condition: value, assetNo: value, availableQuantity: 1,
    reservedQuantity: 0, createdAt: new Date("2026-01-01"), location: null, locationText: value,
    note: value, requestLockedById: null, sourceRecordId: value, sourceSystem: value,
    serialNo: value, stockCode: value, isRecommended: false, recommendedAt: null as Date | null,
    assetModel: { name: value ?? "", brand: value, category: { name: value ?? "" }, typeName: value, description: value, modelNo: value, partNo: value },
    customFieldValues: [{ field: { key: "length" }, valueText: value }],
  };
}

describe("inventory sorting", () => {
  it.each(inventorySortKeys)("accepts the %s data column", (key) => {
    expect(parseInventorySortBy(key)).toBe(key);
  });
  it.each([undefined, "image", "action", "__proto__", "constructor", "model; DROP TABLE assets", "custom:"])("rejects invalid sort %s", (key) => {
    expect(parseInventorySortBy(key)).toBe("model");
  });
  it("supports dynamic specification keys and legacy URL aliases", () => {
    expect(parseInventorySortBy("custom:length")).toBe("custom:length");
    expect(parseInventorySortBy("serial_no")).toBe("serialNo");
    expect(parseInventorySortBy("total_qty")).toBe("availability");
  });
  const textKeys = inventorySortKeys.filter((key) => !["availability", "createdAt", "status", "requestLock", "condition"].includes(key));
  it.each(textKeys)("sorts %s case-insensitively and puts missing values last in both directions", (key) => {
    const rows = [asset("b", "beta"), asset("c", "-"), asset("a", "Alpha"), asset("d", ""), asset("e", null)];
    expect(sortInventoryRows(rows, key, "asc").map((row) => row.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(sortInventoryRows(rows, key, "desc").map((row) => row.id)).toEqual(["b", "a", "c", "d", "e"]);
  });
  it("sorts actual available quantities numerically, including zero", () => {
    const rows = [asset("ten"), asset("two"), asset("zero")].map((row, index) => ({ ...row, availableQuantity: [10, 2, 0][index] }));
    expect(sortInventoryRows(rows, "availability", "asc").map((row) => row.id)).toEqual(["zero", "two", "ten"]);
    expect(sortInventoryRows(rows, "availability", "desc").map((row) => row.id)).toEqual(["ten", "two", "zero"]);
  });
  it("sorts numeric custom lengths numerically and keeps null/dash/blank at the bottom", () => {
    const rows = [asset("ten", "10"), asset("two", "2"), asset("empty", null), asset("dash", "-"), asset("blank", " ")];
    expect(sortInventoryRows(rows, "custom:length", "asc").map((row) => row.id)).toEqual(["two", "ten", "blank", "dash", "empty"]);
    expect(sortInventoryRows(rows, "custom:length", "desc").map((row) => row.id)).toEqual(["ten", "two", "blank", "dash", "empty"]);
  });
  it("sorts text custom values alphabetically rather than coercing numbers from unit-bearing strings", () => {
    expect(sortInventoryRows([asset("b", "beta"), asset("a", "Alpha")], "custom:length", "asc").map((row) => row.id)).toEqual(["a", "b"]);
  });
  it("uses the displayed status label, including fully reserved Ready rows", () => {
    const rows = [{ ...asset("reserved"), availableQuantity: 0, reservedQuantity: 1 }, { ...asset("borrowed"), status: "BORROW" as const }, asset("ready")];
    expect(sortInventoryRows(rows, "status", "asc").map((row) => row.id)).toEqual(["borrowed", "ready", "reserved"]);
  });
  it("sorts condition, request lock and timestamps by their respective values", () => {
    expect(sortInventoryRows([asset("used", "USED"), asset("new", "NEW")], "condition", "asc").map((row) => row.id)).toEqual(["new", "used"]);
    const rows = [{ ...asset("free"), createdAt: new Date("2026-02-01") }, { ...asset("locked"), requestLockedById: "u", createdAt: new Date("2025-12-31") }];
    expect(sortInventoryRows(rows, "requestLock", "asc").map((row) => row.id)).toEqual(["locked", "free"]);
    expect(sortInventoryRows(rows, "createdAt", "asc").map((row) => row.id)).toEqual(["locked", "free"]);
  });
  it("keeps recommendation order only in the default view", () => {
    const rows = [asset("a", "Alpha"), { ...asset("c", "Zulu"), isRecommended: true, recommendedAt: new Date("2026-02-01") }, { ...asset("b", "Beta"), isRecommended: true, recommendedAt: new Date("2026-01-01") }];
    expect(sortInventoryRows(rows, "model", "asc", true).map((row) => row.id)).toEqual(["b", "c", "a"]);
    expect(sortInventoryRows(rows, "model", "asc").map((row) => row.id)).toEqual(["a", "b", "c"]);
  });
  it("preserves filters and visibility parameters, and resets pagination in a sort URL", () => {
    const href = buildInventorySortHref("/dashboard/network", "q=cisco&category=Switch&category=Module&favorite=1&condition=USED&page=3&columns=model", "custom:length", "desc");
    const params = new URL(href, "http://localhost").searchParams;
    expect(params.getAll("category")).toEqual(["Switch", "Module"]);
    expect(Object.fromEntries(params)).toMatchObject({ q: "cisco", favorite: "1", condition: "USED", page: "1", columns: "model", sort: "custom:length", dir: "desc" });
  });
  it("does not mutate input and gives stable ID ordering for ties", () => {
    const rows = [asset("b", "Alpha"), asset("a", "alpha")];
    for (const dir of ["asc", "desc"] as const) expect(sortInventoryRows(rows, "model", dir).map((row) => row.id)).toEqual(["a", "b"]);
    expect(rows[0].id).toBe("b");
  });
  it.each(["model", "custom:length"] as InventorySortBy[])("sorts the entire result before taking page slices for %s", (key) => {
    const rows = Array.from({ length: 51 }, (_, index) => asset(String(index).padStart(2, "0"), String(51 - index).padStart(2, "0")));
    const sorted = sortInventoryRows(rows, key, "asc");
    expect(sorted[0].id).toBe("50");
    expect(new Set([...sorted.slice(0, 25), ...sorted.slice(25, 50), ...sorted.slice(50)].map((row) => row.id)).size).toBe(51);
  });
});

import { describe, expect, it } from "vitest";
import type { ProjectRow } from "@/lib/project-management";
import { filterProjectList, paginateProjectList, PROJECT_PAGE_SIZE } from "./project-list";

const project = (changes: Partial<ProjectRow> = {}): ProjectRow => ({
  id: "project", projectId: "P2612-01", name: "Project Alpha", customerName: "Acme", status: "ACTIVE",
  canDelete: false, canManage: false, canApprove: false, lead: null,
  leads: [{ id: "lead", name: "Suriya K.", email: "private-lead@example.test", position: null }],
  members: [{ id: "member", name: "Tanawat W.", email: "private-member@example.test", position: null }], ...changes,
});
const find = (query: string) => filterProjectList([project()], query, "ALL", "ALL");

describe("project list search and status", () => {
  it.each(["alpha", "ACME", "suriya", "tanawat", "P2612-01"])("searches the requested fields: %s", (query) => expect(find(query)).toHaveLength(1));
  it("requires every query term, across fields and regardless of word order", () => {
    expect(find("  Acme   SURIYA ")).toHaveLength(1);
    expect(find("Tanawat Alpha")).toHaveLength(1);
    expect(find("Acme missing")).toHaveLength(0);
  });
  it("supports phrases without matching across separate field boundaries", () => {
    expect(find('"Project Alpha" Acme')).toHaveLength(1);
    expect(find('"Acme Suriya"')).toHaveLength(0);
  });
  it("does not include emails or statuses as accidental text matches", () => {
    expect(find("private-lead@example.test")).toHaveLength(0);
    expect(find("private-member@example.test")).toHaveLength(0);
    expect(find("ACTIVE")).toHaveLength(0);
  });
  it("limits a field-specific search to that field", () => {
    expect(filterProjectList([project()], "Acme", "ALL", "LEAD")).toHaveLength(0);
    expect(filterProjectList([project()], "Suriya", "ALL", "LEAD")).toHaveLength(1);
    expect(filterProjectList([project()], "Tanawat", "ALL", "MEMBER")).toHaveLength(1);
  });
  it("supports Thai and Unicode width normalization", () => {
    const rows = [project({ name: "ติดตั้ง ระบบเครือข่าย", customerName: "บริษัททดสอบ" })];
    expect(filterProjectList(rows, "เครือข่าย บริษัท", "ALL", "ALL")).toHaveLength(1);
    expect(find("Ａｃｍｅ")).toHaveLength(1);
  });
  it("ranks exact names before partial matches and preserves ties", () => {
    const rows = [project({ id: "partial", name: "Alpha backup" }), project({ id: "exact", name: "Alpha" })];
    expect(filterProjectList(rows, "Alpha", "ALL", "PROJECT").map((row) => row.id)).toEqual(["exact", "partial"]);
    expect(filterProjectList(rows, "", "ALL", "ALL").map((row) => row.id)).toEqual(["partial", "exact"]);
  });
  it("keeps pending approvals in All and treats Closed as the requested expired bucket", () => {
    const rows = [project(), project({ id: "closed", status: "CLOSED" }), project({ id: "pending", status: "PENDING_APPROVAL" })];
    expect(filterProjectList(rows, "", "ALL", "ALL")).toHaveLength(3);
    expect(filterProjectList(rows, "", "ACTIVE", "ALL").map((row) => row.id)).toEqual(["project"]);
    expect(filterProjectList(rows, "", "CLOSED", "ALL").map((row) => row.id)).toEqual(["closed"]);
  });
});

describe("project pagination", () => {
  const rows = Array.from({ length: 51 }, (_, index) => project({ id: String(index), name: `Project ${index}` }));
  it("shows 25 items, then 25, then the remainder without overlap", () => {
    expect(PROJECT_PAGE_SIZE).toBe(25);
    const first = paginateProjectList(rows, 1), second = paginateProjectList(rows, 2), last = paginateProjectList(rows, 3);
    expect([first.rows.length, second.rows.length, last.rows.length]).toEqual([25, 25, 1]);
    expect(new Set([...first.rows, ...second.rows, ...last.rows].map((row) => row.id)).size).toBe(51);
    expect(last).toMatchObject({ page: 3, totalPages: 3, from: 51, to: 51, total: 51 });
  });
  it("clamps stale pages after search, sync or deletion and handles empty results", () => {
    expect(paginateProjectList(rows.slice(0, 2), 3)).toMatchObject({ page: 1, totalPages: 1, from: 1, to: 2 });
    expect(paginateProjectList([], 2)).toMatchObject({ page: 1, totalPages: 1, from: 0, to: 0, rows: [] });
  });
  it("filters all rows before slicing a page", () => {
    const filtered = filterProjectList(rows, "Project 50", "ACTIVE", "PROJECT");
    expect(paginateProjectList(filtered, 1).rows.map((row) => row.id)).toEqual(["50"]);
  });
});

import { describe, expect, it } from "vitest";
import { planServiceHubProjectLinks, projectIdentityKey, type LegacyProjectLink } from "./servicehub-project-links";
const legacy = (id = "warehouse-1", name = "Project", customerName = "Customer"): LegacyProjectLink => ({ id, projectId: `P2612-${id}`, name, customerName, serviceHubSourceId: null });
const source = (source_id = "26-1132", detail = "Project", customer = "Customer") => ({ source_id, detail, customer });

describe("read-only legacy project link planning", () => {
  it("proposes unique exact pairs only for human approval", () => {
    const project = legacy();
    const report = planServiceHubProjectLinks([project], [source()]);
    expect(report.suggestedLinks).toEqual([{ project, source: source(), requiresApproval: true }]);
    expect(report.summary.requiresReview).toBe(true);
    expect(project.serviceHubSourceId).toBeNull();
  });
  it("does not select arbitrarily when multiple SOCs match one legacy project", () => {
    const report = planServiceHubProjectLinks([legacy()], [source("1"), source("2")]);
    expect(report.suggestedLinks).toHaveLength(0);
    expect(report.ambiguous[0].sources).toHaveLength(2);
  });
  it("does not select arbitrarily when multiple legacy projects match one SOC", () => {
    const report = planServiceHubProjectLinks([legacy("1"), legacy("2")], [source()]);
    expect(report.suggestedLinks).toHaveLength(0);
    expect(report.ambiguous[0].projects).toHaveLength(2);
  });
  it("never recommends a SOC already linked elsewhere", () => {
    const linked = { ...legacy("linked", "Renamed"), serviceHubSourceId: "26-1132" };
    const report = planServiceHubProjectLinks([linked, legacy()], [source()]);
    expect(report.suggestedLinks).toHaveLength(0);
    expect(report.ambiguous[0].reason).toBe("source_already_linked");
  });
  it("reports renamed/unmatched legacy rows rather than fuzzy-matching them", () => {
    const report = planServiceHubProjectLinks([legacy("1", "PROJECT")], [source()]);
    expect(report.unmatchedLegacy).toHaveLength(1);
    expect(report.newSourceCandidates).toHaveLength(1);
    expect(report.summary.requiresReview).toBe(true);
  });
  it("accepts stable source links despite changed names and flags stale/duplicate links", () => {
    const project = { ...legacy("1", "Old name"), serviceHubSourceId: "26-1132" };
    expect(planServiceHubProjectLinks([project], [source()]).summary).toMatchObject({ alreadyLinked: 1, requiresReview: false });
    expect(planServiceHubProjectLinks([project], []).staleLinks).toHaveLength(1);
    expect(planServiceHubProjectLinks([project, { ...project, id: "2" }], [source()]).duplicateLinks).toHaveLength(1);
  });
  it("normalizes only whitespace boundaries and Unicode canonical form", () => {
    expect(projectIdentityKey(" Project ", " Customer ")).toBe(projectIdentityKey("Project", "Customer"));
    expect(projectIdentityKey("Cafe\u0301", "ลูกค้า")).toBe(projectIdentityKey("Caf\u00e9", "ลูกค้า"));
    expect(projectIdentityKey("Project-A", "Customer")).not.toBe(projectIdentityKey("Project A", "Customer"));
  });
  it("rejects unvalidated duplicate source IDs", () => {
    expect(() => planServiceHubProjectLinks([], [source(), source()])).toThrow("Source IDs must be unique");
  });
});

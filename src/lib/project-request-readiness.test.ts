import { describe, expect, it } from "vitest";
import { isProjectReadyForRequest } from "./project-request-readiness";

describe("synced project request readiness", () => {
  it("preserves manual project behavior", () => {
    expect(isProjectReadyForRequest({ serviceHubSourceId: null, leadUserId: null, members: [] })).toBe(true);
  });
  it.each([
    { leadUserId: null, members: [] },
    { leadUserId: "lead", members: [] },
    { leadUserId: null, members: [{ projectTag: "TEAM_MEMBER" }] },
    { leadUserId: null, members: [{ projectTag: "LEAD_PROJECT" }] },
  ])("rejects incomplete synced assignments: %j", (assignments) => {
    expect(isProjectReadyForRequest({ serviceHubSourceId: "soc", ...assignments })).toBe(false);
  });
  it("accepts the legacy lead with a team member", () => {
    expect(isProjectReadyForRequest({ serviceHubSourceId: "soc", leadUserId: "lead", members: [{ projectTag: "TEAM_MEMBER" }] })).toBe(true);
  });
  it("accepts tagged leads with a team member", () => {
    expect(isProjectReadyForRequest({ serviceHubSourceId: "soc", leadUserId: null, members: [{ projectTag: "LEAD_PROJECT" }, { projectTag: "TEAM_MEMBER" }] })).toBe(true);
  });
});

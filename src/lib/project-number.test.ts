import { describe, expect, it } from "vitest";
import { monthlyProjectPrefix, projectIdAllocator } from "./project-number";

describe("monthly project numbers", () => {
  it("uses the Gregorian month in Asia/Bangkok", () => {
    expect(monthlyProjectPrefix(new Date("2026-12-31T16:59:59Z"))).toBe("P2612-");
    expect(monthlyProjectPrefix(new Date("2026-12-31T17:00:00Z"))).toBe("P2701-");
  });
  it("starts at 01 and increments without counting deleted gaps", () => {
    const next = projectIdAllocator(["P2612-01", "P2612-09", "P2611-99", "legacy"], new Date("2026-12-15T10:00Z"));
    expect(next()).toBe("P2612-10");
    expect(next()).toBe("P2612-11");
  });
  it("resets in a new month", () => {
    expect(projectIdAllocator(["P2612-99"], new Date("2027-01-01T00:00Z"))()).toBe("P2701-01");
  });
  it("supports more than 99 projects without wrapping or sorting strings", () => {
    expect(projectIdAllocator(["P2612-99", "P2612-100"], new Date("2026-12-15T10:00Z"))()).toBe("P2612-101");
  });
});

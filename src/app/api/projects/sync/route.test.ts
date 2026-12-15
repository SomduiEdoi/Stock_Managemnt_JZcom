import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), sync: vi.fn(), data: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({ ...await original<typeof import("@/lib/api")>(), requireApiUser: mocks.actor }));
vi.mock("@/lib/servicehub-projects", () => ({ syncServiceHubProjects: mocks.sync }));
vi.mock("@/lib/project-management", () => ({ getProjectManagementData: mocks.data }));
import { POST } from "./route";
import { WorkflowError } from "@/lib/workflow";
const request = (origin = "http://localhost") => new NextRequest("http://localhost/api/projects/sync", { method: "POST", headers: { origin } });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("APP_URL", "");
  mocks.actor.mockResolvedValue({ id: "user", roles: ["USER"] });
  mocks.sync.mockResolvedValue({ created: 1, updated: 1, unchanged: 0, total: 2 });
  mocks.data.mockResolvedValue({ projects: [{ id: "project" }] });
});
describe("project sync API", () => {
  it("allows authenticated page visitors to trigger trusted-source sync and returns refreshed projects", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ summary: { created: 1, updated: 1 }, projects: [{ id: "project" }] });
  });
  it("rejects anonymous requests before contacting ServiceHub", async () => {
    mocks.actor.mockRejectedValue(new WorkflowError("Unauthorized.", 401));
    expect((await POST(request())).status).toBe(401);
    expect(mocks.sync).not.toHaveBeenCalled();
  });
  it("rejects cross-origin triggers", async () => {
    expect((await POST(request("https://attacker.example"))).status).toBe(403);
    expect(mocks.sync).not.toHaveBeenCalled();
  });
  it("supports the configured reverse-proxy origin", async () => {
    vi.stubEnv("APP_URL", "https://warehouse.example");
    expect((await POST(request("https://warehouse.example"))).status).toBe(200);
  });
  it("returns an actionable integration failure without overwriting the UI data", async () => {
    mocks.sync.mockRejectedValue(new WorkflowError("ServiceHub integration is not configured.", 503));
    expect((await POST(request())).status).toBe(503);
    expect(mocks.data).not.toHaveBeenCalled();
  });
});

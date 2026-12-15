import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchServiceHubProjects, parseServiceHubProjects, syncServiceHubProjects } from "./servicehub-projects";
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const record = { source_id: "26-1132", detail: " งานติดตั้งระบบ ", customer: " ลูกค้า ", status: "Active" };
describe("ServiceHub project response validation", () => {
  it("blocks sync while paused, without fetching upstream", async () => {
    vi.stubEnv("SERVICEHUB_SYNC_ENABLED", "false");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(syncServiceHubProjects()).rejects.toMatchObject({ statusCode: 503, code: "SERVICEHUB_SYNC_DISABLED" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("accepts array and projects-envelope responses, including Thai and trimmed text", () => {
    const expected = [{ source_id: "26-1132", detail: "งานติดตั้งระบบ", customer: "ลูกค้า", status: "ACTIVE" }];
    expect(parseServiceHubProjects([record])).toEqual(expected);
    expect(parseServiceHubProjects({ projects: [record] })).toEqual(expected);
  });
  it("deduplicates identical pairs and rejects conflicting statuses", () => {
    expect(parseServiceHubProjects([record, record])).toHaveLength(1);
    expect(() => parseServiceHubProjects([record, { ...record, status: "Closed" }])).toThrow("conflicting");
  });
  it.each([[{ ...record, source_id: "" }], [{ ...record, customer: null }], [{ ...record, status: "Pending" }], { data: "invalid" }])("rejects invalid data %j", (body) => {
    expect(() => parseServiceHubProjects(body)).toThrow("invalid project data");
  });
  it("keeps different SOCs separate and supplies a fallback name", () => {
    expect(parseServiceHubProjects([record, { ...record, source_id: "26-1133", status: "Closed" }])).toHaveLength(2);
    expect(parseServiceHubProjects([{ ...record, detail: "   " }])[0].detail).toBe("SOC 26-1132");
    expect(() => parseServiceHubProjects([record, { ...record, detail: "changed" }])).toThrow("conflicting");
  });
  it("does not fetch without configuration", async () => {
    vi.stubEnv("SERVICEHUB_API_URL", ""); vi.stubEnv("SERVICEHUB_API_KEY", "");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await expect(fetchServiceHubProjects()).rejects.toMatchObject({ statusCode: 503 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sends the server-only key to the configured integration endpoint without caching", async () => {
    vi.stubEnv("SERVICEHUB_API_URL", "https://servicehub.example/"); vi.stubEnv("SERVICEHUB_API_KEY", "test-key");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify([record]))); vi.stubGlobal("fetch", fetch);
    expect(await fetchServiceHubProjects()).toHaveLength(1);
    expect(String(fetch.mock.calls[0][0])).toBe("https://servicehub.example/api/integration/projects");
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "GET", headers: { "X-API-Key": "test-key" }, cache: "no-store", redirect: "error" });
  });
  it.each([new Response("private upstream details", { status: 401 }), new Response("not JSON")])("hides upstream response bodies", async (response) => {
    vi.stubEnv("SERVICEHUB_API_URL", "https://servicehub.example"); vi.stubEnv("SERVICEHUB_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    await expect(fetchServiceHubProjects()).rejects.toMatchObject({ statusCode: 502 });
  });
  it("bounds oversized responses", async () => {
    vi.stubEnv("SERVICEHUB_API_URL", "https://servicehub.example"); vi.stubEnv("SERVICEHUB_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x".repeat(5 * 1024 * 1024 + 1))));
    await expect(fetchServiceHubProjects()).rejects.toMatchObject({ statusCode: 502, code: "SERVICEHUB_INVALID_DATA" });
  });
});

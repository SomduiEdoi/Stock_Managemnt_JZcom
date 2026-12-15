import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), reset: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({ ...await original<typeof import("@/lib/api")>(), requireApiUser: mocks.actor }));
vi.mock("@/lib/admin-password-reset", async (original) => ({ ...await original<typeof import("@/lib/admin-password-reset")>(), resetLocalPassword: mocks.reset }));
import { POST } from "./route";
import { WorkflowError } from "@/lib/workflow";
const context = { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) };
const input = { newPassword: "Temporary-Password123!", confirmPassword: "Temporary-Password123!" };
const request = (body: unknown = input, origin = "http://localhost") => new NextRequest("http://localhost/api/users/11111111-1111-4111-8111-111111111111/password", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("APP_URL", ""); mocks.actor.mockResolvedValue({ id: "admin", roles: ["ADMIN"] }); mocks.reset.mockResolvedValue(undefined); });
describe("admin password reset API", () => {
  it("passes only the authenticated actor and route target", async () => {
    expect((await POST(request(), context)).status).toBe(200);
    expect(mocks.reset).toHaveBeenCalledWith({ id: "admin", roles: ["ADMIN"] }, (await context.params).id, input);
  });
  it("rejects anonymous requests", async () => {
    mocks.actor.mockRejectedValue(new WorkflowError("Unauthorized.", 401));
    expect((await POST(request(), context)).status).toBe(401);
    expect(mocks.reset).not.toHaveBeenCalled();
  });
  it("rejects cross-origin requests", async () => {
    expect((await POST(request(input, "https://attacker.example"), context)).status).toBe(403);
    expect(mocks.reset).not.toHaveBeenCalled();
  });
  it("accepts the configured HTTPS proxy origin", async () => {
    vi.stubEnv("APP_URL", "https://warehouse.example");
    expect((await POST(request(input, "https://warehouse.example"), context)).status).toBe(200);
  });
  it.each([{ confirmPassword: "mismatch" }, { userId: "another-user" }, { newPassword: "weak", confirmPassword: "weak" }])("rejects invalid input %j", async (value) => {
    expect((await POST(request({ ...input, ...value }), context)).status).toBe(400);
    expect(mocks.reset).not.toHaveBeenCalled();
  });
});

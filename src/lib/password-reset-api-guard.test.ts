import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getUserFromSessionToken: mocks.user }));
import { requireApiUser } from "./api";
beforeEach(() => { mocks.user.mockResolvedValue({ id: "local-user", mustChangePassword: true }); });
describe("mandatory password change API gate", () => {
  it.each(["/api/inventory/export", "/api/users", "/api/transactions", "/api/users/target/password"])("blocks %s", async (path) => {
    await expect(requireApiUser(new NextRequest(`http://localhost${path}`))).rejects.toMatchObject({ statusCode: 403, code: "PASSWORD_CHANGE_REQUIRED" });
  });
  it.each(["/api/auth/change-password", "/api/auth/logout", "/api/auth/me"])("allows %s", async (path) => {
    expect(await requireApiUser(new NextRequest(`http://localhost${path}`))).toMatchObject({ id: "local-user" });
  });
  it("still rejects anonymous requests", async () => {
    mocks.user.mockResolvedValue(null);
    await expect(requireApiUser(new NextRequest("http://localhost/api/auth/change-password"))).rejects.toMatchObject({ statusCode: 401 });
  });
});

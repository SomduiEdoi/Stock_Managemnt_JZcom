import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ find: vi.fn(), token: "", redirect: vi.fn((path: string) => { throw new Error(`REDIRECT:${path}`); }) }));
vi.mock("@/lib/db", () => ({ db: { user: { findFirst: mocks.find } } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: mocks.token }) }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
import { getCurrentUser, getUserFromSessionToken } from "./auth";
import { createSessionToken } from "./session";
beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-password-reset-session-secret"); vi.clearAllMocks();
  mocks.token = createSessionToken("local-user");
  mocks.find.mockResolvedValue({ id: "local-user", provider: "LOCAL", mustChangePassword: true, sessionVersion: 0, roles: [{ role: { code: "USER" } }], organizationAssignments: [], warehousePermissions: [] });
});
describe("password-reset session enforcement", () => {
  it("revokes all pre-reset tokens", async () => {
    mocks.find.mockResolvedValue({ sessionVersion: 1 });
    expect(await getUserFromSessionToken(mocks.token)).toBeNull();
  });
  it("accepts only the latest session version", async () => {
    expect(await getUserFromSessionToken(createSessionToken("local-user", Date.now(), 0))).toMatchObject({ mustChangePassword: true });
    expect(await getUserFromSessionToken(createSessionToken("local-user", Date.now(), 2))).toBeNull();
  });
  it("redirects protected pages to the mandatory password change", async () => {
    await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/change-password");
  });
  it("allows only the dedicated page to read the forced-change identity", async () => {
    expect(await getCurrentUser(true)).toMatchObject({ id: "local-user", mustChangePassword: true });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

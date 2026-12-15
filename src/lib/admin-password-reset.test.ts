import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "./auth";
const mocks = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), audit: vi.fn(), transaction: vi.fn(), hash: vi.fn(), compare: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: mocks.find }, $transaction: mocks.transaction } }));
vi.mock("bcryptjs", () => ({ hash: mocks.hash, compare: mocks.compare }));
import { resetLocalPassword, resetLocalPasswordSchema } from "./admin-password-reset";
const actor = { id: "admin", roles: ["ADMIN"] } as CurrentUser;
const input = { newPassword: "Temporary-Password123!", confirmPassword: "Temporary-Password123!" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.find.mockResolvedValue({ provider: "LOCAL", localUsername: "local-user", passwordHash: "old-hash", sessionVersion: 2 });
  mocks.hash.mockResolvedValue("new-hash"); mocks.compare.mockResolvedValue(false); mocks.update.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation((callback) => callback({ user: { updateMany: mocks.update }, loginAudit: { create: mocks.audit } }));
});
describe("administrator Local password reset", () => {
  it("sets a hash, requires a password change and invalidates old sessions atomically", async () => {
    await resetLocalPassword(actor, "target", input);
    expect(mocks.hash).toHaveBeenCalledWith(input.newPassword, 12);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "target", provider: "LOCAL", sessionVersion: 2, passwordHash: "old-hash" }, data: { passwordHash: "new-hash", mustChangePassword: true, sessionVersion: { increment: 1 } } });
    expect(mocks.audit).toHaveBeenCalledWith({ data: { userId: "target", mode: "LOCAL", result: "PASSWORD_RESET_BY_ADMIN:admin" } });
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(input.newPassword);
  });
  it.each(["STOREMAN", "USER"])("rejects %s before reading account data", async (role) => {
    await expect(resetLocalPassword({ ...actor, roles: [role] } as CurrentUser, "target", input)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.find).not.toHaveBeenCalled();
  });
  it("rejects an admin who still needs to change their password", async () => {
    await expect(resetLocalPassword({ ...actor, mustChangePassword: true }, "target", input)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("rejects AD targets", async () => {
    mocks.find.mockResolvedValue({ provider: "AD", localUsername: null });
    await expect(resetLocalPassword(actor, "target", input)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.hash).not.toHaveBeenCalled();
  });
  it("rejects missing accounts", async () => {
    mocks.find.mockResolvedValue(null);
    await expect(resetLocalPassword(actor, "target", input)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("can set a first password for a Local account", async () => {
    mocks.find.mockResolvedValue({ provider: "LOCAL", localUsername: "local-user", passwordHash: null, sessionVersion: 0 });
    await resetLocalPassword(actor, "target", input);
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalled();
  });
  it("rejects reuse and concurrent resets", async () => {
    mocks.compare.mockResolvedValueOnce(true);
    await expect(resetLocalPassword(actor, "target", input)).rejects.toThrow("different password");
    mocks.update.mockResolvedValue({ count: 0 });
    await expect(resetLocalPassword(actor, "target", input)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it.each([{ confirmPassword: "mismatch" }, { newPassword: "weak", confirmPassword: "weak" }, { role: "ADMIN" }])("rejects invalid payload %j", (value) => {
    expect(resetLocalPasswordSchema.safeParse({ ...input, ...value }).success).toBe(false);
  });
});

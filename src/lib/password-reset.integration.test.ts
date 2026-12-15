import { randomUUID } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { Prisma, PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "./auth";

const context = vi.hoisted(() => ({ tx: null as Prisma.TransactionClient | null }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) {
  if (!context.tx) throw new Error("Database access outside rollback transaction");
  if (key === "$transaction") return (callback: (tx: Prisma.TransactionClient) => unknown) => callback(context.tx!);
  return Reflect.get(context.tx, key);
} }) }));
import { resetLocalPassword } from "./admin-password-reset";
import { changeLocalPassword } from "./change-local-password";
import { getUserFromSessionToken } from "./auth";
import { requireApiUser } from "./api";
import { createSessionToken, SESSION_COOKIE_NAME } from "./session";

const enabled = process.env.RUN_POSTGRES_AUTH_TESTS === "1";
const client = enabled ? new PrismaClient() : null;
afterAll(async () => { await client?.$disconnect(); });

describe.skipIf(!enabled)("Local password reset PostgreSQL lifecycle", () => {
  it("resets another admin without changing roles, revokes sessions, forces change and prevents temporary-password reuse", async () => {
    const rollback = new Error("EXPECTED_PASSWORD_TEST_ROLLBACK");
    let completed = false;
    try {
      await client!.$transaction(async (tx) => {
        context.tx = tx;
        const role = await tx.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
        const marker = `reset-${randomUUID()}`;
        const target = await tx.user.create({ data: { name: marker, provider: "LOCAL", localUsername: marker, passwordHash: await hash("Original-Password123!", 12), roles: { create: { roleId: role.id } } } });
        const actor = await tx.user.create({ data: { name: `${marker}-actor`, provider: "LOCAL", localUsername: `${marker}-actor`, roles: { create: { roleId: role.id } } } });
        const admin = { id: actor.id, roles: ["ADMIN"] } as CurrentUser;
        const oldToken = createSessionToken(target.id);
        expect(await getUserFromSessionToken(oldToken)).toMatchObject({ id: target.id });
        const temporary = "Temporary-Password123!";
        await resetLocalPassword(admin, target.id, { newPassword: temporary, confirmPassword: temporary });
        const reset = await tx.user.findUniqueOrThrow({ where: { id: target.id }, include: { roles: true } });
        expect(reset.mustChangePassword).toBe(true);
        expect(reset.sessionVersion).toBe(1);
        expect(reset.roles.map((entry) => entry.roleId)).toEqual([role.id]);
        expect(await compare(temporary, reset.passwordHash!)).toBe(true);
        expect(await getUserFromSessionToken(oldToken)).toBeNull();
        const temporaryToken = createSessionToken(target.id, Date.now(), reset.sessionVersion);
        const temporaryRequest = (path: string) => new NextRequest(`http://localhost${path}`, { headers: { cookie: `${SESSION_COOKIE_NAME}=${temporaryToken}` } });
        await expect(requireApiUser(temporaryRequest("/api/inventory/export"))).rejects.toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
        expect(await requireApiUser(temporaryRequest("/api/auth/change-password"))).toMatchObject({ id: target.id });
        const permanent = "Permanent-Password456!";
        await changeLocalPassword(target.id, { currentPassword: temporary, newPassword: permanent, confirmPassword: permanent });
        const changed = await tx.user.findUniqueOrThrow({ where: { id: target.id } });
        expect(changed.mustChangePassword).toBe(false);
        expect(changed.sessionVersion).toBe(2);
        expect(await compare(temporary, changed.passwordHash!)).toBe(false);
        expect(await compare(permanent, changed.passwordHash!)).toBe(true);
        expect(await getUserFromSessionToken(temporaryToken)).toBeNull();
        const finalToken = createSessionToken(target.id, Date.now(), changed.sessionVersion);
        expect(await requireApiUser(new NextRequest("http://localhost/api/inventory/export", { headers: { cookie: `${SESSION_COOKIE_NAME}=${finalToken}` } }))).toMatchObject({ id: target.id, mustChangePassword: false });
        const audit = await tx.loginAudit.findMany({ where: { userId: target.id } });
        expect(audit.map((entry) => entry.result)).toEqual(expect.arrayContaining([`PASSWORD_RESET_BY_ADMIN:${actor.id}`, "PASSWORD_CHANGED"]));
        expect(JSON.stringify(audit)).not.toContain(temporary);
        completed = true;
        throw rollback;
      }, { timeout: 30000 });
    } catch (error) { if (error !== rollback) throw error; }
    finally { context.tx = null; }
    expect(completed).toBe(true);
  });
});

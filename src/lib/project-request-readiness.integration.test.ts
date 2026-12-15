import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "./auth";

const context = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get: (_target, key) => Reflect.get(context.db as object, key) }) }));
import { getRequestProjectsForUser } from "./request-cart";

const enabled = process.env.RUN_POSTGRES_SCOPE_TESTS === "1";
const client = enabled ? new PrismaClient() : null;
afterAll(async () => { await client?.$disconnect(); });

describe.skipIf(!enabled)("project dropdown PostgreSQL readiness", () => {
  it("hides incomplete synced projects, exposes completed assignments immediately and hides them again when removed", async () => {
    const databaseName = new URL(process.env.DATABASE_URL!).pathname;
    if (!["/stock_audit_test", "/stock_ci"].includes(databaseName)) throw new Error("Requires an isolated audit or CI test database");
    const rollback = new Error("EXPECTED_ROLLBACK");
    await expect(client!.$transaction(async (tx) => {
      context.db = tx;
      const marker = randomUUID();
      const lead = await tx.user.create({ data: { name: marker } });
      const member = await tx.user.create({ data: { name: `${marker}-member` } });
      const outsider = await tx.user.create({ data: { name: `${marker}-outsider` } });
      const project = await tx.project.create({ data: { name: marker, projectId: marker, serviceHubSourceId: marker } });
      const user = (id: string, roles: CurrentUser["roles"]) => ({ id, roles } as CurrentUser);
      const visible = async (actor: CurrentUser) => (await getRequestProjectsForUser(actor)).some((row) => row.id === project.id);
      const admin = user(outsider.id, ["ADMIN"]);
      const storeman = user(outsider.id, ["STOREMAN"]);
      expect(await visible(admin)).toBe(false);
      await tx.project.update({ where: { id: project.id }, data: { leadUserId: lead.id } });
      expect(await visible(admin)).toBe(false);
      expect(await visible(storeman)).toBe(false);
      await tx.project.update({ where: { id: project.id }, data: { leadUserId: null, members: { create: { userId: member.id, projectTag: "TEAM_MEMBER" } } } });
      expect(await visible(admin)).toBe(false);
      await tx.projectMember.create({ data: { projectId: project.id, userId: lead.id, projectTag: "LEAD_PROJECT" } });
      expect(await visible(admin)).toBe(true);
      expect(await visible(storeman)).toBe(true);
      expect(await visible(user(lead.id, ["USER"]))).toBe(true);
      expect(await visible(user(member.id, ["USER"]))).toBe(true);
      expect(await visible(user(outsider.id, ["USER"]))).toBe(false);
      await tx.projectMember.deleteMany({ where: { projectId: project.id, projectTag: "TEAM_MEMBER" } });
      expect(await visible(admin)).toBe(false);
      throw rollback;
    })).rejects.toBe(rollback);
    context.db = null;
  });
});

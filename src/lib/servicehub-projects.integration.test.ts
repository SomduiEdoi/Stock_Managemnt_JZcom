import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "./auth";
const context = vi.hoisted(() => ({ client: null as PrismaClient | null }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) {
  if (!context.client) throw new Error("Test database is unavailable");
  const value = Reflect.get(context.client, key);
  return typeof value === "function" ? value.bind(context.client) : value;
} }) }));
import { importServiceHubProjects } from "./servicehub-projects";
import { createProjectForAdmin } from "./project-management";
import { monthlyProjectPrefix } from "./project-number";

const enabled = process.env.RUN_POSTGRES_WORKFLOW_TESTS === "1";
const client = enabled ? new PrismaClient() : null;
context.client = client;
afterAll(async () => { await client?.$disconnect(); });

describe.skipIf(!enabled)("ServiceHub project integration", () => {
  it("is idempotent and preserves assignments/IDs across renames and status changes", async () => {
    const marker = `SH-${randomUUID().slice(0, 12)}`;
    const user = await client!.user.create({ data: { name: marker } });
    try {
      const rows = [{ source_id: marker, detail: `${marker}-งานติดตั้ง`, customer: "ลูกค้าทดสอบ", status: "ACTIVE" as const }];
      expect(await importServiceHubProjects(rows)).toMatchObject({ created: 1 });
      const project = await client!.project.findFirstOrThrow({ where: { name: rows[0].detail } });
      expect(project.projectId).toMatch(/^P\d{4}-\d{2,}$/);
      expect(project.leadUserId).toBeNull();
      expect(await client!.projectMember.count({ where: { projectId: project.id } })).toBe(0);
      await client!.project.update({ where: { id: project.id }, data: { leadUserId: user.id, description: "Warehouse-owned details", members: { create: { userId: user.id, projectTag: "TEAM_MEMBER" } } } });
      expect(await importServiceHubProjects(rows)).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
      expect(await importServiceHubProjects([{ ...rows[0], detail: `${marker}-renamed`, status: "CLOSED" }])).toMatchObject({ created: 0, updated: 1 });
      const updated = await client!.project.findUniqueOrThrow({ where: { id: project.id }, include: { members: true } });
      expect(updated).toMatchObject({ projectId: project.projectId, name: `${marker}-renamed`, customerName: rows[0].customer, status: "CLOSED", leadUserId: user.id, description: "Warehouse-owned details" });
      expect(updated.members).toHaveLength(1);
      expect(updated.members[0].userId).toBe(user.id);
    } finally {
      await client!.project.deleteMany({ where: { name: { startsWith: marker } } });
      await client!.user.delete({ where: { id: user.id } });
    }
  });

  it("serializes concurrent manual adds and syncs under one numbering lock", async () => {
    const marker = `SH-CONCURRENT-${randomUUID().slice(0, 12)}`;
    const role = await client!.role.findUniqueOrThrow({ where: { code: "USER" } });
    const lead = await client!.user.create({ data: { name: marker, roles: { create: { roleId: role.id } } } });
    const actor = { id: lead.id, roles: ["ADMIN"] } as CurrentUser;
    try {
      const rows = [{ source_id: marker, detail: `${marker}-import`, customer: marker, status: "ACTIVE" as const }];
      const results = await Promise.all([
        createProjectForAdmin(actor, { name: `${marker}-manual`, customerName: marker, projectId: "CLIENT-MUST-NOT-CHOOSE", leadUserIds: [lead.id], memberUserIds: [] }),
        importServiceHubProjects(rows),
        importServiceHubProjects(rows),
      ]);
      const projects = await client!.project.findMany({ where: { name: { startsWith: marker } } });
      expect(projects).toHaveLength(2);
      expect(new Set(projects.map((project) => project.projectId)).size).toBe(2);
      expect(projects.every((project) => project.projectId.startsWith(monthlyProjectPrefix()))).toBe(true);
      expect(results[0].projectId).not.toBe("CLIENT-MUST-NOT-CHOOSE");
      expect(results[1].created + results[2].created).toBe(1);
    } finally {
      await client!.project.deleteMany({ where: { name: { startsWith: marker } } });
      await client!.userRole.deleteMany({ where: { userId: lead.id } });
      await client!.user.delete({ where: { id: lead.id } });
    }
  });

  it("blocks legacy collisions until a link is approved, then keeps different SOCs separate", async () => {
    const marker = `SH-IDENTITY-${randomUUID().slice(0, 12)}`;
    try {
      await client!.project.create({ data: { name: marker, customerName: marker, projectId: marker } });
      const rows = [
        { source_id: `${marker}-1`, detail: marker, customer: marker, status: "ACTIVE" as const },
        { source_id: `${marker}-2`, detail: marker, customer: marker, status: "CLOSED" as const },
      ];
      await expect(importServiceHubProjects(rows)).rejects.toMatchObject({ statusCode: 409, code: "PROJECT_LINK_REQUIRED" });
      expect(await client!.project.count({ where: { name: marker } })).toBe(1);
      await client!.project.update({ where: { projectId: marker }, data: { serviceHubSourceId: rows[0].source_id } });
      expect(await importServiceHubProjects(rows)).toMatchObject({ created: 1, updated: 0, unchanged: 1 });
      expect(await importServiceHubProjects(rows)).toMatchObject({ created: 0, unchanged: 2 });
      expect(await client!.project.count({ where: { name: marker } })).toBe(2);
      expect((await client!.project.findUniqueOrThrow({ where: { projectId: marker } })).serviceHubSourceId).toBe(rows[0].source_id);
      await expect(importServiceHubProjects([rows[0], { ...rows[0], status: "CLOSED" }])).rejects.toMatchObject({ statusCode: 502 });
    } finally { await client!.project.deleteMany({ where: { name: { startsWith: marker } } }); }
  });

  it("rolls back earlier updates and inserts when a later row requires legacy linking", async () => {
    const marker = `SH-ROLLBACK-${randomUUID().slice(0, 12)}`;
    try {
      const linked = await client!.project.create({ data: { name: `${marker}-linked`, customerName: marker, projectId: `${marker}-1`, serviceHubSourceId: `${marker}-s1` } });
      await client!.project.create({ data: { name: `${marker}-legacy`, customerName: marker, projectId: `${marker}-2` } });
      await expect(importServiceHubProjects([
        { source_id: `${marker}-s1`, detail: `${marker}-changed`, customer: marker, status: "CLOSED" },
        { source_id: `${marker}-s2`, detail: `${marker}-new`, customer: marker, status: "ACTIVE" },
        { source_id: `${marker}-s3`, detail: `${marker}-legacy`, customer: marker, status: "ACTIVE" },
      ])).rejects.toMatchObject({ code: "PROJECT_LINK_REQUIRED" });
      expect(await client!.project.findUniqueOrThrow({ where: { id: linked.id } })).toMatchObject({ name: `${marker}-linked`, status: "ACTIVE" });
      expect(await client!.project.count({ where: { name: `${marker}-new` } })).toBe(0);
    } finally { await client!.project.deleteMany({ where: { customerName: marker } }); }
  });
});

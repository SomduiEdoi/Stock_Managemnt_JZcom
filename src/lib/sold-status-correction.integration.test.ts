import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "./auth";

const context = vi.hoisted(() => ({ tx: null as Prisma.TransactionClient | null, user: null as CurrentUser | null }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) {
  if (!context.tx) throw new Error("Outside rollback fixture");
  if (key === "$transaction") return (callback: (tx: Prisma.TransactionClient) => unknown) => callback(context.tx!);
  return Reflect.get(context.tx, key);
} }) }));
vi.mock("@/lib/api", async original => ({ ...(await original<typeof import("./api")>()), requireApiUser: async () => context.user! }));
import { PATCH } from "@/app/api/assets/[id]/route";
import { getAssetEditForUser } from "./asset-edit";

const enabled = process.env.RUN_POSTGRES_SCOPE_TESTS === "1";
const client = enabled ? new PrismaClient() : null;
afterAll(async () => { await client?.$disconnect(); });

describe.skipIf(!enabled)("Warehouse-scoped status correction", () => {
  it.each([true, false])("records an atomic audited correction for serialized=%s", async isSerialized => {
    if (!["/stock_ci", "/stock_audit_test"].includes(new URL(process.env.DATABASE_URL!).pathname)) throw new Error("Requires isolated test database");
    const rollback = new Error("EXPECTED_ROLLBACK");
    await expect(client!.$transaction(async tx => {
      context.tx = tx;
      const marker = `COR-${randomUUID().slice(0, 12)}`;
      const admin = await tx.user.create({ data: { name: marker } });
      const warehouse = await tx.assetWarehouse.create({ data: { code: marker, prefix: marker, name: marker } });
      const category = await tx.assetCategory.create({ data: { warehouseId: warehouse.id, name: "Module" } });
      const type = await tx.assetType.create({ data: { categoryId: category.id, name: "SFP", code: "SFP" } });
      const model = await tx.assetModel.create({ data: { warehouseId: warehouse.id, categoryId: category.id, assetTypeId: type.id, name: "Correction QA", brand: "Cisco", typeName: type.name, isSerialized, partNo: "P-01" } });
      const asset = await tx.asset.create({ data: { warehouseId: warehouse.id, assetModelId: model.id, status: "SOLD", stockCode: marker, serialNo: isSerialized ? marker : null, assetQuantity: isSerialized ? 1 : 5, note: "Original remark", locationText: "Rack A" } });
      await tx.assetStatusHistory.create({ data: { assetId: asset.id, actionType: "IMPORT", toStatus: "SOLD", changedById: admin.id, note: "Imported incorrectly" } });
      const actor = (roles: CurrentUser["roles"]) => ({ id: admin.id, name: marker, roles, permissions: [{ warehouseCode: marker, canView: true, canManage: true }], organizationAssignments: [] } as unknown as CurrentUser);
      const input = { warehouseCode: marker, categoryName: "Module", typeName: "SFP", modelName: "Correction QA", brand: "Cisco", partNo: "P-01", modelTrackMethod: isSerialized ? "SERIAL" : "QUANTITY", serialNo: asset.serialNo, quantity: asset.assetQuantity, locationText: "Rack A", status: "READY", note: "Original remark", statusCorrectionReason: "แก้สถานะ Sold ที่นำเข้าผิด" };
      const patch = (changes: object = {}) => PATCH(new NextRequest(`http://localhost/api/assets/${asset.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...input, ...changes }) }), { params: Promise.resolve({ id: asset.id }) });
      context.user = actor(["ADMIN"]);
      const adminEdit = await getAssetEditForUser(context.user, asset.id);
      expect(adminEdit.kind === "ok" && adminEdit.options.statuses).toEqual(["SOLD", "READY", "REQUEST", "BORROW", "USING", "FAIL", "LOST", "NEED_CHECK"]);
      for (const reason of [null, "", "   "]) expect((await patch({ statusCorrectionReason: reason })).status).toBe(400);
      expect((await patch({ statusCorrectionReason: "x".repeat(2001) })).status).toBe(400);
      context.user = actor(["STOREMAN"]);
      const storeEdit = await getAssetEditForUser(context.user, asset.id);
      expect(storeEdit.kind === "ok" && storeEdit.options.statuses).toEqual(adminEdit.kind === "ok" ? adminEdit.options.statuses : []);
      expect((await patch()).status).toBe(200);
      await tx.asset.update({ where: { id: asset.id }, data: { status: "SOLD" } });
      await tx.assetStatusHistory.deleteMany({ where: { assetId: asset.id, fromStatus: "SOLD" } });
      context.user = { ...actor(["STOREMAN"]), permissions: [{ warehouseCode: "OTHER", canView: true, canManage: true }] };
      expect((await patch()).status).toBe(403);
      context.user = actor(["USER"]);
      expect((await patch()).status).toBe(403);
      context.user = actor(["ADMIN"]);
      expect((await patch({ status: "FAIL", statusCorrectionReason: null })).status).toBe(400);
      const pending = await tx.transaction.create({ data: { type: "BORROW", status: "BORROWED", workflowStatus: "PENDING", purpose: marker, createdById: admin.id, requestedById: admin.id, items: { create: { assetId: asset.id, assetModelId: model.id, requestedQuantity: 1, toStatus: "BORROW" } } } });
      expect((await patch()).status).toBe(409);
      await tx.transaction.delete({ where: { id: pending.id } });
      const sale = await tx.transaction.create({ data: { type: "SOLD", status: "COMPLETED", workflowStatus: "COMPLETED", purpose: marker, createdById: admin.id, requestedById: admin.id, items: { create: { assetId: asset.id, assetModelId: model.id, requestedQuantity: 1, toStatus: "SOLD", dispatchedAt: new Date() } } } });
      expect((await patch()).status).toBe(409);
      expect((await tx.asset.findUniqueOrThrow({ where: { id: asset.id } })).status).toBe("SOLD");
      await tx.transaction.delete({ where: { id: sale.id } });
      await tx.assetReservation.create({ data: { assetId: asset.id, userId: admin.id, quantity: 1 } });
      expect((await patch()).status).toBe(409);
      await tx.assetReservation.deleteMany({ where: { assetId: asset.id } });
      if (!isSerialized) expect((await patch({ quantity: 0 })).status).toBe(400);
      const result = await patch();
      expect(result.status, await result.clone().text()).toBe(200);
      const saved = await tx.asset.findUniqueOrThrow({ where: { id: asset.id } });
      expect(saved).toMatchObject({ status: "READY", assetQuantity: asset.assetQuantity, note: "Original remark", updatedById: admin.id });
      const histories = await tx.assetStatusHistory.findMany({ where: { assetId: asset.id }, orderBy: { changedAt: "asc" } });
      expect(histories).toHaveLength(2);
      expect(histories[0].note).toBe("Imported incorrectly");
      const correction = histories.find(row => row.fromStatus === "SOLD")!;
      expect(correction).toMatchObject({ actionType: "STATUS_CHANGE", fromStatus: "SOLD", toStatus: "READY", changedById: admin.id, previousQuantity: asset.assetQuantity, newQuantity: asset.assetQuantity, stockCode: marker });
      expect(correction.note).toContain(input.statusCorrectionReason);
      expect(correction.changedAt).toBeInstanceOf(Date);
      for (const status of ["BORROW", "USING", "SOLD", "FAIL", "LOST", "NEED_CHECK", "REQUEST", "READY"] as const) {
        const response = await patch({ status, statusCorrectionReason: `Correct to ${status}` });
        expect(response.status, await response.clone().text()).toBe(200);
      }
      const allCorrections = await tx.assetStatusHistory.findMany({ where: { assetId: asset.id, actionType: "STATUS_CHANGE" } });
      expect(allCorrections).toHaveLength(9);
      expect(allCorrections.every(row => row.changedById === admin.id && row.note?.startsWith("[Status correction:"))).toBe(true);
      await tx.asset.update({ where: { id: asset.id }, data: { status: "BORROW" } });
      const borrow = await tx.transaction.create({ data: { type: "BORROW", status: "BORROWED", workflowStatus: "COMPLETED", purpose: marker, createdById: admin.id, requestedById: admin.id, items: { create: { assetId: asset.id, assetModelId: model.id, requestedQuantity: 1, toStatus: "BORROW", dispatchedAt: new Date() } } } });
      expect((await patch()).status).toBe(409);
      await tx.transaction.delete({ where: { id: borrow.id } });
      context.user = actor(["STOREMAN"]);
      expect((await patch()).status).toBe(200);
      const latest = await tx.assetStatusHistory.findFirstOrThrow({ where: { assetId: asset.id }, orderBy: { changedAt: "desc" } });
      expect(latest).toMatchObject({ fromStatus: "BORROW", toStatus: "READY", changedById: admin.id, actionType: "STATUS_CHANGE" });
      throw rollback;
    }, { timeout: 30000 })).rejects.toBe(rollback);
    context.tx = null;
    context.user = null;
  });
});

import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "./auth";

const context = vi.hoisted(() => ({ tx: null as Prisma.TransactionClient | null }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) {
  if (!context.tx) throw new Error("Database access outside rollback fixture");
  return Reflect.get(context.tx, key);
} }) }));
import { getNetworkInventoryForUser, normalizeNetworkInventoryFilters } from "./network-inventory";
import { getServerInventoryForUser, normalizeServerInventoryFilters } from "./server-inventory";
import { getWarehouseInventoryForUser, normalizeWarehouseInventoryFilters } from "./warehouse-inventory";

const enabled = process.env.RUN_POSTGRES_SCOPE_TESTS === "1";
const client = enabled ? new PrismaClient() : null;
afterAll(async () => { await client?.$disconnect(); });

describe.skipIf(!enabled)("warehouse sorting before pagination in PostgreSQL", () => {
  it.each(["NETWORK", "SERVER", "INSTALLATION"])("sorts all data and dynamic fields with filters in %s", async (code) => {
    if (!["/stock_ci", "/stock_audit_test"].includes(new URL(process.env.DATABASE_URL!).pathname)) throw new Error("Requires isolated test database");
    const rollback = new Error("EXPECTED_ROLLBACK");
    await expect(client!.$transaction(async (tx) => {
      context.tx = tx;
      const marker = `sort-${randomUUID()}`;
      const userRecord = await tx.user.create({ data: { name: marker } });
      const user = { ...userRecord, roles: ["ADMIN"], permissions: [], organizationAssignments: [] } as unknown as CurrentUser;
      const warehouse = await tx.assetWarehouse.upsert({ where: { code }, update: {}, create: { code, name: code, prefix: code } });
      const category = await tx.assetCategory.create({ data: { warehouseId: warehouse.id, name: marker } });
      const field = await tx.assetCategoryCustomField.create({ data: { categoryId: category.id, key: "length", label: "Length", dataType: "NUMBER" } });
      const ids: string[] = [];
      for (let index = 0; index < 4; index++) {
        const model = await tx.assetModel.create({ data: { warehouseId: warehouse.id, categoryId: category.id, name: `${marker}-${index}`, brand: "test", typeName: "Cable", isSerialized: false, partNo: ["beta", "Alpha", "-", null][index], description: ["Zulu", "alpha", "-", null][index] } });
        const asset = await tx.asset.create({ data: { warehouseId: warehouse.id, assetModelId: model.id, assetQuantity: [10, 2, 5, 3][index], status: "READY", condition: "USED", note: ["beta", "Alpha", "-", null][index], locationText: ["Z", "a", "-", null][index], stockCode: `${marker}-${index}`, customFieldValues: { create: { fieldId: field.id, valueText: ["10", "2", "-", null][index] } } } });
        ids.push(asset.id);
      }
      await tx.assetReservation.create({ data: { assetId: ids[0], userId: user.id, quantity: 9 } });
      const query = async (sort: string, dir = "asc", page = 1, allRows = false) => {
        const params = { q: marker, category: marker, brand: "test", condition: "USED", sort, dir, page: String(page) };
        if (code === "NETWORK") return getNetworkInventoryForUser(user, { ...normalizeNetworkInventoryFilters(params), pageSize: 2 }, allRows);
        if (code === "SERVER") return getServerInventoryForUser(user, { ...normalizeServerInventoryFilters(params), pageSize: 2 }, allRows);
        return getWarehouseInventoryForUser(user, code, { ...normalizeWarehouseInventoryFilters(params), pageSize: 2 }, allRows);
      };
      for (const key of ["partNo", "remark", "custom:length"]) {
        expect((await query(key)).rows.map((row) => row.id)).toEqual([ids[1], ids[0]]);
        expect((await query(key, "desc")).rows.map((row) => row.id)).toEqual([ids[0], ids[1]]);
        expect((await query(key, "asc", 2)).rows.map((row) => row.id).sort()).toEqual(ids.slice(2).sort());
      }
      expect((await query("availability")).rows.map((row) => row.id)).toEqual([ids[0], ids[1]]);
      expect((await query("availability", "desc")).rows.map((row) => row.id)).toEqual([ids[2], ids[3]]);
      expect((await query("description")).rows.map((row) => row.id)).toEqual([ids[1], ids[0]]);
      expect((await query("location")).rows.map((row) => row.id)).toEqual([ids[1], ids[0]]);
      const exported = await query("custom:length", "asc", 1, true);
      expect(exported.rows).toHaveLength(4);
      expect(exported.total).toBe(4);
      expect(exported.rows.slice(0, 2).map((row) => row.id)).toEqual([ids[1], ids[0]]);
      throw rollback;
    }, { timeout: 30000 })).rejects.toBe(rollback);
    context.tx = null;
  });
});

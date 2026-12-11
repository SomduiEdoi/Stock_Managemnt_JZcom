import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(), warehouse: vi.fn(), server: vi.fn(), network: vi.fn(), general: vi.fn(),
}));
vi.mock("@/lib/api", async (original) => ({ ...await original<typeof import("@/lib/api")>(), requireApiUser: mocks.user }));
vi.mock("@/lib/db", () => ({ db: { assetWarehouse: { findFirst: mocks.warehouse } } }));
vi.mock("@/lib/server-inventory", () => ({ getServerInventoryForUser: mocks.server, normalizeServerInventoryFilters: (value: unknown) => value }));
vi.mock("@/lib/network-inventory", () => ({ getNetworkInventoryForUser: mocks.network, normalizeNetworkInventoryFilters: (value: unknown) => value }));
vi.mock("@/lib/warehouse-inventory", () => ({ getWarehouseInventoryForUser: mocks.general, normalizeWarehouseInventoryFilters: (value: unknown) => value }));
import { GET } from "./route";
import { WorkflowError } from "@/lib/workflow";

const request = (query: string) => new NextRequest(`http://localhost/api/inventory/export?${query}`);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: "user", roles: ["USER"], permissions: [] });
  mocks.warehouse.mockResolvedValue({ id: "warehouse" });
  for (const getter of [mocks.server, mocks.network, mocks.general]) getter.mockResolvedValue({ rows: [{ id: "asset" }] });
});

describe("authenticated cross-warehouse export", () => {
  it.each(["SERVER", "NETWORK", "INSTALLATION", "SALE_STOCK"])("exports %s without warehouse view permission", async (warehouse) => {
    const response = await GET(request(`warehouse=${warehouse}&category=Fiber&q=cable&page=4&favorite=1`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rows: [{ id: "asset" }] });
    const getter = warehouse === "SERVER" ? mocks.server : warehouse === "NETWORK" ? mocks.network : mocks.general;
    const args = getter.mock.calls[0];
    expect(args.slice(-2)).toEqual([true, "export"]);
    expect(args[warehouse === "SERVER" || warehouse === "NETWORK" ? 1 : 2]).toEqual({ category: "Fiber", q: "cable", page: 1, favorite: "1" });
    expect(args[0]).toEqual({ id: "user", roles: ["USER"], permissions: [] });
  });
  it("rejects anonymous export before accessing data", async () => {
    mocks.user.mockRejectedValue(new WorkflowError("Unauthorized.", 401));
    expect((await GET(request("warehouse=SERVER"))).status).toBe(401);
    expect(mocks.warehouse).not.toHaveBeenCalled();
    expect(mocks.server).not.toHaveBeenCalled();
  });
  it("rejects missing warehouse", async () => {
    expect((await GET(request(""))).status).toBe(400);
  });
  it("rejects unknown or inactive warehouse rather than downloading an empty export", async () => {
    mocks.warehouse.mockResolvedValue(null);
    expect((await GET(request("warehouse=MISSING"))).status).toBe(404);
    expect(mocks.general).not.toHaveBeenCalled();
  });
  it("allows a valid empty filtered result", async () => {
    mocks.server.mockResolvedValue({ rows: [] });
    const response = await GET(request("warehouse=SERVER&q=no-match"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rows: [] });
  });
  it("omits image columns from the API export dataset", async () => {
    mocks.server.mockResolvedValue({ rows: [{ id: "asset", imageRef: "data:image/png;base64,AAAA", asset_image: "url", note: "remark" }] });
    const response = await GET(request("warehouse=SERVER"));
    expect(await response.json()).toEqual({ rows: [{ id: "asset", note: "remark" }] });
  });
});

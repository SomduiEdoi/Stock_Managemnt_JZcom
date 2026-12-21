import { assetStatusLabels } from "./status-style";
import type { AssetStatus } from "@prisma/client";

export const inventorySortKeys = [
  "status", "condition", "assetNo", "availability", "brand", "category", "createdAt",
  "description", "location", "model", "modelNo", "partNo", "remark", "requestLock",
  "sourceRecord", "sourceSystem", "serialNo", "stockCode", "type",
] as const;
export type InventorySortBy = typeof inventorySortKeys[number] | `custom:${string}`;
export type InventorySortDirection = "asc" | "desc";

const aliases: Record<string, InventorySortBy> = {
  serial_no: "serialNo", part_no: "partNo", stock_code: "stockCode", total_qty: "availability",
  totalQuantity: "availability", asset_no: "assetNo", model_no: "modelNo", note: "remark",
};

export function parseInventorySortBy(value: string | undefined): InventorySortBy {
  if (value && Object.hasOwn(aliases, value)) return aliases[value];
  if (inventorySortKeys.includes(value as typeof inventorySortKeys[number])) return value as InventorySortBy;
  // Custom keys are data, never SQL identifiers or expressions.
  return value?.startsWith("custom:") && value.length > 7 && value.length <= 207 && !/[\u0000-\u001f]/.test(value)
    ? value as InventorySortBy : "model";
}

type SortableAsset = {
  id: string;
  status: AssetStatus;
  condition?: string | null;
  assetNo?: string | null;
  availableQuantity: number;
  reservedQuantity?: number;
  createdAt?: Date | string;
  location?: { name: string } | null;
  locationText: string | null;
  note?: string | null;
  requestLockedById?: string | null;
  sourceRecordId?: string | null;
  sourceSystem?: string | null;
  serialNo: string | null;
  stockCode: string | null;
  isRecommended: boolean;
  recommendedAt?: Date | string | null;
  assetModel: {
    name: string; brand: string | null; category: { name: string } | null; typeName: string | null;
    description?: string | null; modelNo?: string | null; partNo?: string | null;
  };
  customFieldValues?: Array<{ valueText: string | null; field: { key: string; dataType?: string } }>;
};

function sortValue(row: SortableAsset, key: InventorySortBy): string | number | null | undefined {
  if (key.startsWith("custom:")) return row.customFieldValues?.find((value) => value.field.key === key.slice(7))?.valueText;
  switch (key) {
    case "availability": return row.availableQuantity;
    case "status": return assetStatusLabels[row.status === "READY" && (row.reservedQuantity ?? 0) > 0 && row.availableQuantity <= 0 ? "REQUEST" : row.status];
    case "condition": return row.condition;
    case "assetNo": return row.assetNo;
    case "brand": return row.assetModel.brand;
    case "category": return row.assetModel.category?.name;
    case "createdAt": return row.createdAt ? new Date(row.createdAt).getTime() : null;
    case "description": return row.assetModel.description;
    case "location": return row.location?.name ?? row.locationText;
    case "model": return row.assetModel.name;
    case "modelNo": return row.assetModel.modelNo;
    case "partNo": return row.assetModel.partNo;
    case "remark": return row.note;
    case "requestLock": return row.requestLockedById ? "Locked" : "No active lock";
    case "sourceRecord": return row.sourceRecordId;
    case "sourceSystem": return row.sourceSystem;
    case "serialNo": return row.serialNo;
    case "stockCode": return row.stockCode;
    case "type": return row.assetModel.typeName;
  }
}

function isEmpty(value: unknown) {
  return value == null || (typeof value === "number" && !Number.isFinite(value)) ||
    (typeof value === "string" && ["", "-"].includes(value.trim()));
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: false });
const numericText = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function sortInventoryRows<T extends SortableAsset>(
  rows: T[], key: InventorySortBy, direction: InventorySortDirection, prioritizeRecommended = false,
): T[] {
  const values = rows.map((row) => ({ row, value: sortValue(row, key) }));
  const populated = values.filter(({ value }) => !isEmpty(value));
  const numeric = key === "availability" || key === "createdAt" || (key.startsWith("custom:") && populated.length > 0 &&
    populated.every(({ value }) => typeof value === "number" || numericText.test(String(value).trim())));
  return values.sort((left, right) => {
    if (prioritizeRecommended) {
      const pinned = Number(right.row.isRecommended) - Number(left.row.isRecommended);
      if (pinned) return pinned;
      if (left.row.isRecommended && right.row.isRecommended) {
        const time = new Date(left.row.recommendedAt ?? 0).getTime() - new Date(right.row.recommendedAt ?? 0).getTime();
        if (time) return time;
      }
    }
    const emptyLeft = isEmpty(left.value), emptyRight = isEmpty(right.value);
    if (emptyLeft !== emptyRight) return emptyLeft ? 1 : -1;
    const compared = emptyLeft ? 0 : numeric
      ? Number(left.value) - Number(right.value)
      : collator.compare(String(left.value).trim(), String(right.value).trim());
    return compared * (direction === "desc" ? -1 : 1) || collator.compare(left.row.id, right.row.id);
  }).map(({ row }) => row);
}

export function buildInventorySortHref(pathname: string, search: string, key: InventorySortBy, direction: InventorySortDirection) {
  const params = new URLSearchParams(search);
  params.set("sort", key);
  params.set("dir", direction);
  params.set("page", "1");
  return `${pathname}?${params.toString()}`;
}

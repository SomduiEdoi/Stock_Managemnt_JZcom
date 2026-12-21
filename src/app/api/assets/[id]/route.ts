import { AssetStatus } from "@prisma/client";
import { AssetTrackMethod } from "@/lib/asset-tracking";
import { NextRequest } from "next/server";
import { z } from "zod";
import {
  apiErrorResponse,
  readJsonBody,
  requireApiUser, apiJson } from "@/lib/api";
import { deleteAssetForUser, updateAssetForUser } from "@/lib/asset-edit";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const nullableString = (max: number) =>
  z.string().trim().max(max).optional().nullable();

const updateAssetSchema = z.object({
  statusCorrectionReason: nullableString(2000),
  assetNo: nullableString(255),
  brand: nullableString(255),
  customFields: z.record(z.string(), nullableString(2000)).optional().default({}),
  categoryName: nullableString(255),
  description: nullableString(2000),
  warehouseCode: z.string().trim().min(1).max(32),
  imageRef: z.string().trim().max(2_000_000).optional().nullable(),
  isActive: z.boolean().optional(),
  locationCode: nullableString(255),
  locationName: nullableString(255),
  locationText: nullableString(255),
  modelName: z.string().trim().min(1).max(255),
  modelTrackMethod: z.nativeEnum(AssetTrackMethod).optional(),
  modelNo: nullableString(255),
  note: z.string().trim().max(2000).optional().nullable(),
  partNo: nullableString(255),
  serialNo: nullableString(255),
  sourceRecordId: nullableString(255),
  sourceSystem: nullableString(255),
  status: z.nativeEnum(AssetStatus),
  quantity: z.coerce.number().int().nonnegative().optional().nullable(),
  typeName: nullableString(255),
});

const paramsSchema = z.object({ id: z.string().uuid() });

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const user = await requireApiUser(request);
    const { id } = paramsSchema.parse(await context.params);
    const body = updateAssetSchema.parse(await readJsonBody(request));
    const asset = await updateAssetForUser(user, id, body);

    return apiJson({ asset });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

import { requireDeleteProof } from "@/lib/destructive-auth";
export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const user = await requireApiUser(request);
    const { id } = paramsSchema.parse(await context.params);
    await requireDeleteProof(request, user.id, `/assets/${id}`);
    const asset = await deleteAssetForUser(user, id);

    return apiJson({ asset });
  } catch (error) {
    return apiErrorResponse(error);
  }
}





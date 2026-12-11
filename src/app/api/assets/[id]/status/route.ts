import { AssetStatus } from "@prisma/client";
import { NextRequest } from "next/server";
import { z } from "zod";
import {
  apiErrorResponse,
  readJsonBody,
  requireApiUser, apiJson } from "@/lib/api";
import { changeAssetStatus } from "@/lib/workflow";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const changeStatusSchema = z.object({
  note: z.string().trim().max(1000).optional().nullable(),
  status: z.nativeEnum(AssetStatus),
});
const paramsSchema = z.object({ id: z.string().uuid() });

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const user = await requireApiUser(request);
    const { id } = paramsSchema.parse(await context.params);
    const body = changeStatusSchema.parse(await readJsonBody(request));
    const asset = await changeAssetStatus(user, {
      assetId: id,
      note: body.note ?? "",
      toStatus: body.status,
    });

    return apiJson({ asset });
  } catch (error) {
    return apiErrorResponse(error);
  }
}


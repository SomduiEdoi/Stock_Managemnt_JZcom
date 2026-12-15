import { NextRequest } from "next/server";
import { requireApiUser, apiJson, apiErrorResponse } from "@/lib/api";
import { db } from "@/lib/db";
import { createProjectIdAllocator } from "@/lib/project-number";
import { WorkflowError } from "@/lib/workflow";

export async function GET(request: NextRequest) {
  try {
    const user = await requireApiUser(request);
    if (!user.roles.some((role) => role === "ADMIN" || role === "USER")) throw new WorkflowError("You cannot create projects.", 403);
    const allocate = await createProjectIdAllocator(db);
    return apiJson({ projectId: allocate() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiErrorResponse(error); }
}

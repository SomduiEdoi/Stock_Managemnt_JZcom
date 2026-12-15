import { NextRequest } from "next/server";
import { requireApiUser, apiJson, apiErrorResponse } from "@/lib/api";
import { syncServiceHubProjects } from "@/lib/servicehub-projects";
import { getProjectManagementData } from "@/lib/project-management";

export async function POST(request: NextRequest) {
  try {
    const origin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : request.nextUrl.origin;
    if (request.headers.get("origin") !== origin) return apiJson({ message: "Invalid request origin." }, { status: 403 });
    const user = await requireApiUser(request);
    const summary = await syncServiceHubProjects();
    const data = await getProjectManagementData(user);
    return apiJson({ summary, projects: data.projects });
  } catch (error) { return apiErrorResponse(error); }
}

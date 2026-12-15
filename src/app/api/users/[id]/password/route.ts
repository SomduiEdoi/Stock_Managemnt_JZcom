import { NextRequest } from "next/server";
import { z } from "zod";
import { apiErrorResponse, apiJson, requireApiUser } from "@/lib/api";
import { readLimitedBody } from "@/lib/upload-limits";
import { resetLocalPassword, resetLocalPasswordSchema } from "@/lib/admin-password-reset";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const expectedOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : request.nextUrl.origin;
    if (request.headers.get("origin") !== expectedOrigin) return apiJson({ message: "Invalid request origin." }, { status: 403 });
    const actor = await requireApiUser(request);
    const id = z.string().uuid().parse((await context.params).id);
    let body: unknown;
    try { body = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 16 * 1024))); }
    catch (error) { if (error instanceof SyntaxError) return apiJson({ message: "Invalid request body." }, { status: 400 }); throw error; }
    await resetLocalPassword(actor, id, resetLocalPasswordSchema.parse(body));
    return apiJson({ ok: true });
  } catch (error) { return apiErrorResponse(error); }
}

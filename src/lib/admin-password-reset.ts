import { hash, compare } from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth";
import { WorkflowError } from "@/lib/workflow";
import { localPasswordSchema } from "@/lib/user-account-schema";

export const resetLocalPasswordSchema = z.object({
  newPassword: localPasswordSchema,
  confirmPassword: z.string(),
}).strict().refine((data) => data.newPassword === data.confirmPassword, { message: "Passwords do not match.", path: ["confirmPassword"] });

export async function resetLocalPassword(actor: CurrentUser, userId: string, input: z.infer<typeof resetLocalPasswordSchema>) {
  if (!actor.roles.includes("ADMIN") || actor.mustChangePassword) throw new WorkflowError("Administrator access is required.", 403);
  const data = resetLocalPasswordSchema.parse(input);
  const user = await db.user.findUnique({ where: { id: userId }, select: { provider: true, localUsername: true, passwordHash: true, sessionVersion: true } });
  if (!user) throw new WorkflowError("User not found.", 404);
  if (user.provider !== "LOCAL" || !user.localUsername) throw new WorkflowError("Only Local accounts can be reset here.", 403);
  if (user.passwordHash && await compare(data.newPassword, user.passwordHash)) throw new WorkflowError("Choose a different password.", 400);
  const passwordHash = await hash(data.newPassword, 12);
  await db.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: userId, provider: "LOCAL", sessionVersion: user.sessionVersion, passwordHash: user.passwordHash },
      data: { passwordHash, mustChangePassword: true, sessionVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw new WorkflowError("Account changed. Refresh and try again.", 409);
    await tx.loginAudit.create({ data: { userId, mode: "LOCAL", result: `PASSWORD_RESET_BY_ADMIN:${actor.id}` } });
  });
}

import { Prisma } from "@prisma/client";

export function monthlyProjectPrefix(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", calendar: "gregory", year: "numeric", month: "2-digit" }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")!.value.slice(-2);
  const month = parts.find((part) => part.type === "month")!.value;
  return `P${year}${month}-`;
}

export function projectIdAllocator(ids: string[], now = new Date()) {
  const prefix = monthlyProjectPrefix(now);
  let sequence = ids.reduce((max, id) => {
    if (!id.startsWith(prefix)) return max;
    const suffix = id.slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  return () => {
    sequence += 1;
    if (!Number.isSafeInteger(sequence)) throw new Error("Project sequence limit reached.");
    return `${prefix}${String(sequence).padStart(2, "0")}`;
  };
}

// Shared by manual creation and ServiceHub imports; held until transaction commit.
export async function lockProjectWrites(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(53002027)`;
}

export async function createProjectIdAllocator(client: Pick<Prisma.TransactionClient, "project">, now = new Date()) {
  const ids = await client.project.findMany({ where: { projectId: { startsWith: monthlyProjectPrefix(now) } }, select: { projectId: true } });
  return projectIdAllocator(ids.map((row) => row.projectId), now);
}

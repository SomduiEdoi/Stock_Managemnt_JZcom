import { loadEnvConfig } from "@next/env";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { fetchServiceHubProjects } from "../src/lib/servicehub-projects";
import { planServiceHubProjectLinks, type LegacyProjectLink } from "../src/lib/servicehub-project-links";

loadEnvConfig(process.cwd());

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--out" || !args[1])) throw new Error("Usage: npx tsx scripts/audit-servicehub-project-links.ts [--out report.json]. This script has no apply mode.");
  const output = resolve(args[1] ?? `.artifacts/servicehub-project-links-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const sources = await fetchServiceHubProjects();
  const snapshot = await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const [context] = await tx.$queryRaw<Array<{ database: string; schema: string }>>`SELECT current_database() AS database, current_schema() AS schema`;
    const [column] = await tx.$queryRaw<Array<{ present: boolean }>>`
      SELECT EXISTS(SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'projects' AND column_name = 'servicehub_source_id') AS present`;
    // Supports pre-migration Go-live schemas without selecting a nonexistent column.
    const sourceColumn = column.present ? Prisma.sql`p.servicehub_source_id` : Prisma.sql`NULL::text`;
    const projects = await tx.$queryRaw<Array<LegacyProjectLink & { leadUserId: string | null; updatedAt: Date; memberCount: number; transactionCount: number }>>(Prisma.sql`
      SELECT p.id::text AS id, p.project_id AS "projectId", p.name,
        p.customer_name AS "customerName", ${sourceColumn} AS "serviceHubSourceId",
        p.lead_user_id::text AS "leadUserId", p.updated_at AS "updatedAt",
        (SELECT count(*)::int FROM project_members m WHERE m.project_id = p.id) AS "memberCount",
        (SELECT count(*)::int FROM transactions t WHERE t.project_id = p.id) AS "transactionCount"
      FROM projects p ORDER BY p.id`);
    return { ...context, sourceColumnPresent: column.present, projects };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60000 });
  const plan = planServiceHubProjectLinks(snapshot.projects, sources);
  const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const report = {
    generatedAt: new Date().toISOString(), readOnly: true, syncWasTriggered: false,
    database: snapshot.database, schema: snapshot.schema, sourceColumnPresent: snapshot.sourceColumnPresent,
    projectSnapshotSha256: digest(snapshot.projects),
    sourceSnapshotSha256: digest([...sources].sort((left, right) => left.source_id.localeCompare(right.source_id))),
    ...plan,
    notes: ["All proposed links require human approval.", "Unmatched legacy rows may be manual projects or renamed SOCs; never link by fuzzy matching automatically.", "Do not enable Sync before reviewing every legacy row. No database writes are performed by this script."],
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2), { encoding: "utf8", flag: "wx" });
  console.log(JSON.stringify({ report: output, database: snapshot.database, sourceColumnPresent: snapshot.sourceColumnPresent, ...plan.summary }, null, 2));
}

main().catch((error) => {
  // Database URLs and upstream credentials must not appear in operational logs.
  console.error(error instanceof Error && error.message.startsWith("Usage:") ? error.message : "Project-link audit failed. Check configuration, connectivity, schema and whether the report file already exists. No database writes were requested.");
  process.exitCode = 1;
}).finally(() => db.$disconnect());

import { ProjectStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { WorkflowError } from "@/lib/workflow";
import { createProjectIdAllocator, lockProjectWrites } from "./project-number";
import { projectIdentityKey } from "./servicehub-project-links";

const projectSchema = z.object({
  source_id: z.string().trim().min(1).max(40),
  detail: z.string().trim().max(10000),
  customer: z.string().trim().min(1).max(10000),
  status: z.enum(["Active", "Closed", "ACTIVE", "CLOSED"]).transform((value) => value.toUpperCase() as "ACTIVE" | "CLOSED"),
});
const responseSchema = z.union([z.array(projectSchema).max(10000), z.object({ projects: z.array(projectSchema).max(10000) })]);
type ServiceHubProject = z.infer<typeof projectSchema>;

export function parseServiceHubProjects(body: unknown) {
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new WorkflowError("ServiceHub returned invalid project data. No projects were changed.", 502, "SERVICEHUB_INVALID_DATA");
  const rows = Array.isArray(parsed.data) ? parsed.data : parsed.data.projects;
  const unique = new Map<string, ServiceHubProject>();
  for (const row of rows) {
    row.detail = row.detail || `SOC ${row.source_id}`;
    const key = row.source_id;
    const previous = unique.get(key);
    if (previous && (previous.status !== row.status || previous.detail !== row.detail || previous.customer !== row.customer)) throw new WorkflowError("ServiceHub returned conflicting project statuses. No projects were changed.", 502, "SERVICEHUB_CONFLICT");
    unique.set(key, row);
  }
  return [...unique.values()];
}

export function isServiceHubConfigured() {
  return Boolean(process.env.SERVICEHUB_API_URL?.trim() && process.env.SERVICEHUB_API_KEY?.trim());
}

export function isServiceHubSyncEnabled() {
  return process.env.SERVICEHUB_SYNC_ENABLED !== "false" && isServiceHubConfigured();
}

export async function fetchServiceHubProjects() {
  if (!isServiceHubConfigured()) throw new WorkflowError("ServiceHub integration is not configured.", 503, "SERVICEHUB_NOT_CONFIGURED");
  let url: URL;
  try {
    const base = new URL(process.env.SERVICEHUB_API_URL!);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error();
    url = new URL(`${base.toString().replace(/\/$/, "")}/api/integration/projects`);
  } catch { throw new WorkflowError("ServiceHub API URL is invalid.", 503, "SERVICEHUB_NOT_CONFIGURED"); }
  try {
    const response = await fetch(url, { method: "GET", headers: { "X-API-Key": process.env.SERVICEHUB_API_KEY!, Accept: "application/json" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new WorkflowError("Unable to fetch projects from ServiceHub.", 502, "SERVICEHUB_UNAVAILABLE");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Empty response");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 5 * 1024 * 1024) { await reader.cancel(); throw new WorkflowError("ServiceHub response is too large.", 502, "SERVICEHUB_INVALID_DATA"); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return parseServiceHubProjects(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    if (error instanceof WorkflowError) throw error;
    throw new WorkflowError("ServiceHub is unavailable or returned invalid JSON. No projects were changed.", 502, "SERVICEHUB_UNAVAILABLE");
  }
}

export async function importServiceHubProjects(rows: ServiceHubProject[]) {
  const validated = parseServiceHubProjects(rows);
  return db.$transaction(async (tx) => {
    await lockProjectWrites(tx);
    const allocate = await createProjectIdAllocator(tx);
    const existing = await tx.project.findMany({ where: { OR: [{ serviceHubSourceId: { in: validated.map(row => row.source_id) } }, { serviceHubSourceId: null }] }, select: { id: true, serviceHubSourceId: true, name: true, customerName: true, status: true } });
    const bySource = new Map(existing.filter((project) => project.serviceHubSourceId !== null).map(project => [project.serviceHubSourceId, project]));
    const legacyIdentities = new Set(existing.filter((project) => project.serviceHubSourceId === null).map((project) => projectIdentityKey(project.name, project.customerName)));
    let created = 0, updated = 0, unchanged = 0;
    for (const row of validated) {
      const project = bySource.get(row.source_id);
      const status = row.status === "ACTIVE" ? ProjectStatus.ACTIVE : ProjectStatus.CLOSED;
      if (project) {
        if (project.status === status && project.name === row.detail && project.customerName === row.customer) { unchanged += 1; continue; }
        await tx.project.update({ where: { id: project.id }, data: { status, name: row.detail, customerName: row.customer } });
        updated += 1;
      } else {
        if (legacyIdentities.has(projectIdentityKey(row.detail, row.customer))) throw new WorkflowError("An unlinked Warehouse project matches this ServiceHub project. Review and link legacy projects before syncing. No projects were changed.", 409, "PROJECT_LINK_REQUIRED");
        await tx.project.create({ data: { serviceHubSourceId: row.source_id, projectId: allocate(), name: row.detail, customerName: row.customer, status, leadUserId: null } });
        created += 1;
      }
    }
    return { created, updated, unchanged, total: validated.length };
  }, { maxWait: 10000, timeout: 60000 });
}

let pendingSync: ReturnType<typeof importServiceHubProjects> | null = null;
export function syncServiceHubProjects() {
  if (!isServiceHubSyncEnabled()) return Promise.reject(new WorkflowError("ServiceHub sync is disabled or not configured.", 503, "SERVICEHUB_SYNC_DISABLED"));
  // Coalesce concurrent page-open/manual triggers within one application instance.
  if (!pendingSync) pendingSync = fetchServiceHubProjects().then(importServiceHubProjects).finally(() => { pendingSync = null; });
  return pendingSync;
}

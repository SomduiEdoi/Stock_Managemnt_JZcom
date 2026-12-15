import type { ProjectRow } from "@/lib/project-management";

export const PROJECT_PAGE_SIZE = 25;
export type ProjectStatusFilter = "ALL" | "ACTIVE" | "CLOSED";
export type ProjectSearchField = "ALL" | "PROJECT" | "CUSTOMER" | "ID" | "LEAD" | "MEMBER";

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}

export function projectSearchValues(project: ProjectRow, field: ProjectSearchField): string[] {
  const values = {
    PROJECT: [project.name], CUSTOMER: [project.customerName], ID: [project.projectId ?? ""],
    LEAD: project.leads.map((lead) => lead.name), MEMBER: project.members.map((member) => member.name),
  };
  return field === "ALL" ? Object.values(values).flat() : values[field];
}

export function filterProjectList(projects: ProjectRow[], query: string, status: ProjectStatusFilter, field: ProjectSearchField) {
  const search = normalize(query);
  const terms = (search.match(/"[^"]+"|[^\s"]+/g) ?? []).map((term) => term.replace(/^"|"$/g, ""));
  return projects.map((project, index) => {
    if (status !== "ALL" && project.status !== status) return null;
    const values = projectSearchValues(project, field).map(normalize);
    if (!terms.every((term) => values.some((value) => value.includes(term)))) return null;
    const rank = !search ? 0 : Math.max(0, ...values.map((value) => value === search ? 100 : value.startsWith(search) ? 60 : value.includes(search) ? 40 : 0));
    return { project, index, rank };
  }).filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((left, right) => right.rank - left.rank || left.index - right.index).map((row) => row.project);
}

export function paginateProjectList(projects: ProjectRow[], requestedPage: number) {
  const totalPages = Math.max(1, Math.ceil(projects.length / PROJECT_PAGE_SIZE));
  const page = Math.min(totalPages, Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1));
  const offset = (page - 1) * PROJECT_PAGE_SIZE;
  return { page, totalPages, rows: projects.slice(offset, offset + PROJECT_PAGE_SIZE), from: projects.length ? offset + 1 : 0, to: Math.min(projects.length, offset + PROJECT_PAGE_SIZE), total: projects.length };
}

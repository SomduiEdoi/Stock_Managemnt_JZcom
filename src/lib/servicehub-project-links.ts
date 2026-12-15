export type LegacyProjectLink = {
  id: string;
  projectId: string;
  name: string;
  customerName: string;
  serviceHubSourceId: string | null;
};

type SourceProjectLink = { source_id: string; detail: string; customer: string };

export function projectIdentityKey(name: string, customer: string) {
  return JSON.stringify([name.trim().normalize("NFC"), customer.trim().normalize("NFC")]);
}

function groupBy<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const identity = key(row);
    groups.set(identity, [...(groups.get(identity) ?? []), row]);
  }
  return groups;
}

// Recommendations only. A unique text match is not proof that two projects share a SOC.
export function planServiceHubProjectLinks(projects: LegacyProjectLink[], sources: SourceProjectLink[]) {
  if (new Set(sources.map((source) => source.source_id)).size !== sources.length) throw new Error("Source IDs must be unique before planning project links.");
  const sourceById = new Map(sources.map((source) => [source.source_id, source]));
  const linked = projects.filter((project) => project.serviceHubSourceId !== null);
  const legacy = projects.filter((project) => project.serviceHubSourceId === null);
  const claimed = groupBy(linked, (project) => project.serviceHubSourceId!);
  const legacyGroups = groupBy(legacy, (project) => projectIdentityKey(project.name, project.customerName));
  const sourceGroups = groupBy(sources, (source) => projectIdentityKey(source.detail, source.customer));
  const suggestedLinks: Array<{ project: LegacyProjectLink; source: SourceProjectLink; requiresApproval: true }> = [];
  const ambiguous: Array<{ projects: LegacyProjectLink[]; sources: SourceProjectLink[]; reason: string }> = [];
  const unmatchedLegacy: LegacyProjectLink[] = [];
  for (const [key, matches] of legacyGroups) {
    const candidates = sourceGroups.get(key) ?? [];
    if (!candidates.length) { unmatchedLegacy.push(...matches); continue; }
    if (matches.length === 1 && candidates.length === 1 && !claimed.has(candidates[0].source_id)) {
      suggestedLinks.push({ project: matches[0], source: candidates[0], requiresApproval: true });
    } else {
      ambiguous.push({ projects: matches, sources: candidates, reason: candidates.some((source) => claimed.has(source.source_id)) ? "source_already_linked" : "multiple_candidates" });
    }
  }
  const staleLinks = linked.filter((project) => !sourceById.has(project.serviceHubSourceId!));
  const duplicateLinks = [...claimed.entries()].filter(([, rows]) => rows.length > 1).map(([source_id, rows]) => ({ source_id, projects: rows }));
  const newSourceCandidates = sources.filter((source) => !claimed.has(source.source_id) && !legacyGroups.has(projectIdentityKey(source.detail, source.customer)));
  return {
    summary: {
      warehouseProjects: projects.length,
      sourceProjects: sources.length,
      alreadyLinked: linked.filter((project) => sourceById.has(project.serviceHubSourceId!)).length,
      unlinkedLegacy: legacy.length,
      suggestedLinks: suggestedLinks.length,
      ambiguousGroups: ambiguous.length,
      unmatchedLegacy: unmatchedLegacy.length,
      staleLinks: staleLinks.length,
      duplicateLinks: duplicateLinks.length,
      newSourceCandidates: newSourceCandidates.length,
      requiresReview: legacy.length > 0 || staleLinks.length > 0 || duplicateLinks.length > 0,
    },
    suggestedLinks,
    ambiguous,
    unmatchedLegacy,
    staleLinks,
    duplicateLinks,
    newSourceCandidates,
  };
}

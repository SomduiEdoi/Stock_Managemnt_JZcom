import type { Prisma } from "@prisma/client";

export const requestProjectReadinessWhere = {
  OR: [
    { serviceHubSourceId: null },
    {
      AND: [
        { OR: [{ leadUserId: { not: null } }, { members: { some: { projectTag: "LEAD_PROJECT" } } }] },
        { members: { some: { projectTag: "TEAM_MEMBER" } } },
      ],
    },
  ],
} satisfies Prisma.ProjectWhereInput;

export function isProjectReadyForRequest(project: {
  serviceHubSourceId?: string | null;
  leadUserId: string | null;
  members: { projectTag?: string }[];
}) {
  return !project.serviceHubSourceId || (
    Boolean(project.leadUserId || project.members.some((member) => member.projectTag === "LEAD_PROJECT")) &&
    project.members.some((member) => member.projectTag === "TEAM_MEMBER")
  );
}

import { useDb } from "@/stores/db";
import { useCurrentUser } from "@/hooks/use-session";
import { activeAssignments, assignmentHistory } from "@/lib/rules/leadership-assignments";
import { DEFAULT_TENANT_ID } from "@/data/mock";
import { todayIso } from "@/lib/ethiopian-calendar";

/** The signed-in student's active leadership assignments (empty for everyone else). */
export function useMyLeadership() {
  const user = useCurrentUser();
  const holders = useDb((s) => s.roleHolders);
  const tenantId = useDb((s) => s.tenantId) ?? DEFAULT_TENANT_ID;
  const studentId = user?.role === "student" ? user.studentId : undefined;
  return {
    active: activeAssignments(holders, studentId, tenantId, todayIso()),
    history: assignmentHistory(holders, studentId, tenantId),
    studentId,
    tenantId,
  };
}

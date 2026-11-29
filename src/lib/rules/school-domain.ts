import { selectableLevel } from "./organization";
import type { EducationalDivision, EducationalLevel, SchoolClass } from "@/types/models";

export const TEACHING_WEEKDAYS = [2, 4, 6, 0] as const;

export function canSaveClass(classes: SchoolClass[], draft: SchoolClass, organization?: { divisions: EducationalDivision[]; levels: EducationalLevel[]; tenantId: string }): boolean {
  return !!draft.name.trim() && (organization ? (selectableLevel(organization.divisions, organization.levels, draft.division_id ?? "", draft.level_id ?? "", organization.tenantId) || classes.some(c => c.id === draft.id && c.division_id === draft.division_id && c.level_id === draft.level_id)) : true)
    && !classes.some(c => c.id !== draft.id && c.academicYearId === draft.academicYearId && c.name.trim() === draft.name.trim());
}

export function legacyClassId(id: string): string {
  const ids: Record<string, string> = { "c-1": "c-1", "c-2": "c-1", "c-3": "c-2", "c-4": "c-3", "c-5": "c-3", "c-6": "c-3" };
  return ids[id] ?? id;
}
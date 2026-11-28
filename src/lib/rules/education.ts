import type { Assessment, LessonSchedule } from "@/types/models";

/** "HH:MM" → minutes since midnight; NaN when malformed. */
export function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return Number.NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return Number.NaN;
  return h * 60 + min;
}

/** Half-open overlap: 08:00–09:00 and 09:00–10:00 do not overlap. */
export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

export type ScheduleError = "time_invalid" | "teacher_conflict" | "room_conflict";
export type ScheduleDraft = Pick<LessonSchedule, "tenant_id" | "academicYearId" | "teacherId" | "day" | "start" | "end" | "room"> & { id?: string };

const sameRoom = (a: string, b: string) => a.trim().toLowerCase() !== "" && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Blocks a schedule whose teacher or classroom is already booked at an overlapping time (same school, year, day). */
export function findScheduleConflict(
  draft: ScheduleDraft,
  existing: readonly LessonSchedule[],
): { error: ScheduleError; with?: LessonSchedule } | null {
  const s = toMinutes(draft.start);
  const e = toMinutes(draft.end);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return { error: "time_invalid" };
  for (const x of existing) {
    if (x.id === draft.id) continue;
    if (x.tenant_id !== draft.tenant_id || x.academicYearId !== draft.academicYearId || x.day !== draft.day) continue;
    if (!timesOverlap(draft.start, draft.end, x.start, x.end)) continue;
    if (x.teacherId === draft.teacherId) return { error: "teacher_conflict", with: x };
    if (sameRoom(x.room, draft.room)) return { error: "room_conflict", with: x };
  }
  return null;
}

export const COURSEWORK_MAX = 40;
export const EXAM_MAX = 60;

export function validScore(a: Pick<Assessment, "coursework" | "exam">): boolean {
  return Number.isFinite(a.coursework) && Number.isFinite(a.exam) &&
    a.coursework >= 0 && a.coursework <= COURSEWORK_MAX && a.exam >= 0 && a.exam <= EXAM_MAX;
}

/** Final score out of 100 = coursework (40) + exam (60). */
export function finalScore(a: Pick<Assessment, "coursework" | "exam">): number {
  return Math.round((a.coursework + a.exam) * 10) / 10;
}

export type PerformanceLevel = "excellent" | "very_good" | "good" | "pass" | "support";
export function performanceLevel(score: number): PerformanceLevel {
  if (score >= 90) return "excellent";
  if (score >= 80) return "very_good";
  if (score >= 70) return "good";
  if (score >= 50) return "pass";
  return "support";
}

export interface RankedStudent { studentId: string; average: number; subjects: number; rank: number; level: PerformanceLevel }

/** Average of each student's final scores in one class/year; equal averages share a rank (1, 1, 3). */
export function rankClass(assessments: readonly Assessment[], classId: string, academicYearId: string): RankedStudent[] {
  const by = new Map<string, number[]>();
  for (const a of assessments) {
    if (a.classId !== classId || a.academicYearId !== academicYearId) continue;
    by.set(a.studentId, [...(by.get(a.studentId) ?? []), finalScore(a)]);
  }
  const rows = [...by.entries()].map(([studentId, scores]) => ({
    studentId,
    average: Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10,
    subjects: scores.length,
  }));
  rows.sort((a, b) => b.average - a.average);
  return rows.map((r, i) => {
    const firstEqual = rows.findIndex((x) => x.average === r.average);
    return { ...r, rank: (firstEqual === -1 ? i : firstEqual) + 1, level: performanceLevel(r.average) };
  });
}

/** Scheduled vs completed sessions per teacher; flags 2+ absences. */
export function teacherAttendanceSummary(
  records: readonly { teacherId: string; status: "completed" | "absent" | "late" }[],
  teacherId: string,
): { total: number; completed: number; absent: number; late: number; flagged: boolean } {
  const mine = records.filter((r) => r.teacherId === teacherId);
  const absent = mine.filter((r) => r.status === "absent").length;
  return {
    total: mine.length,
    completed: mine.filter((r) => r.status === "completed").length,
    absent,
    late: mine.filter((r) => r.status === "late").length,
    flagged: absent >= 2,
  };
}

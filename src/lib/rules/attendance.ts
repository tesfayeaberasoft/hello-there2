import type { AttendanceSession, AttendanceSource, AttendanceStatus, Role, SchoolClass, Student } from "@/types/models";

/** Unstamped legacy class sessions belong to teachers, never general membership history. */
export function attendanceSource(session: Pick<AttendanceSession, "source" | "recordedByRole">): AttendanceSource {
  return session.source ?? (session.recordedByRole === "membership_head" ? "membership" : "teacher");
}

export function attendanceForRole(sessions: AttendanceSession[], role: Role | undefined, stream?: AttendanceSource): AttendanceSession[] {
  const source = role === "membership_head" ? "membership" : role === "teacher" ? "teacher" : stream;
  return source ? sessions.filter(s => attendanceSource(s) === source) : sessions;
}

export function attendanceRoster(students: Student[], classes: SchoolClass[], group: string, yearId: string, source: AttendanceSource): Student[] {
  return students.filter(st => st.status === "active" && (source === "membership"
    ? group === "membership:all" || (group.startsWith("division:")
      ? st.division_id === group.slice(9) || classes.some(c => c.id === st.classId && c.division_id === group.slice(9))
      : st.classId === group)
    : st.enrollments.some(e => e.classId === group && e.academicYearId === yearId && e.status === "enrolled")));
}

/** Only one session per class + academic year + date + session name. */
export function findSessionConflict(
  sessions: AttendanceSession[],
  key: Pick<AttendanceSession, "classId" | "academicYearId" | "date" | "sessionName" | "source">,
  ignoreId?: string,
): AttendanceSession | undefined {
  return sessions.find(
    (s) =>
      s.id !== ignoreId &&
      attendanceSource(s) === attendanceSource(key) &&
      s.classId === key.classId &&
      s.academicYearId === key.academicYearId &&
      s.date === key.date &&
      s.sessionName === key.sessionName,
  );
}

export interface AttendanceSummary {
  present: number;
  absent: number;
  late: number;
  total: number;
  /** Late counts as attended. */
  percent: number;
}

export function summarize(statuses: AttendanceStatus[]): AttendanceSummary {
  const present = statuses.filter((s) => s === "present").length;
  const late = statuses.filter((s) => s === "late").length;
  const absent = statuses.filter((s) => s === "absent").length;
  const total = statuses.length;
  return { present, late, absent, total, percent: total ? ((present + late) / total) * 100 : 0 };
}

export function studentSummary(sessions: AttendanceSession[], studentId: string): AttendanceSummary {
  const statuses: AttendanceStatus[] = [];
  for (const s of sessions) {
    const r = s.records.find((x) => x.studentId === studentId);
    if (r) statuses.push(r.status);
  }
  return summarize(statuses);
}

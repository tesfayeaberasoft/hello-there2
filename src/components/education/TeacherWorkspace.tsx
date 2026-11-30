import { useMemo, useState } from "react";
import { CalendarClock, GraduationCap, NotebookPen, Plus } from "lucide-react";
import { toast } from "sonner";
import { useDb } from "@/stores/db";
import { useCurrentUser } from "@/hooks/use-session";
import { useUrlTab } from "@/hooks/use-url-tab";
import { useQuickDone, type Quick } from "@/components/quick/quick";
import { PageHeader } from "@/components/common/PageHeader";
import { RequirePerm } from "@/components/common/RequirePerm";
import { Fab } from "@/components/common/Fab";
import { Field } from "@/components/common/Field";
import { LevelPick } from "@/components/common/LevelPick";
import { Editor, Pick, Records, TabPills, Text, selectClass } from "@/components/finance/ModuleUi";
import { Button } from "@/components/ui/button";
import { inLevel } from "@/lib/rules/classes";
import { assignedClassesForTeacher, assignedLessonsForTeacher, COURSEWORK_MAX, EXAM_MAX, finalScore, rankClass, validScore } from "@/lib/rules/education";
import { submitOrQueue } from "@/lib/sync-queue";
import { t } from "@/i18n";

const e = t.phase2.education;
const de = t.phase2.deptNav.education;
const TABS = ["timetable", "scores"] as const;
const DAY_ORDER = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

type ScoreDraft = { studentId: string; subject: string; coursework: string; exam: string };

export function TeacherWorkspace({ quick }: { quick?: Quick | undefined } = {}) {
  return <RequirePerm perm="education.view"><TeacherScoresAndSchedule quick={quick} /></RequirePerm>;
}

function TeacherScoresAndSchedule({ quick }: { quick?: Quick | undefined }) {
  const db = useDb();
  const user = useCurrentUser();
  const activeYear = db.academicYears.find((year) => year.status === "active") ?? db.academicYears[0];
  const assignedClasses = useMemo(
    () => user ? assignedClassesForTeacher(user, db.teachers, db.classes).filter((schoolClass) => !activeYear || schoolClass.academicYearId === activeYear.id) : [],
    [user, db.teachers, db.classes, activeYear],
  );
  const assignedLessons = useMemo(
    () => user ? assignedLessonsForTeacher(user, db.teachers, db.classes, db.lessonSchedules).filter((lesson) => lesson.academicYearId === activeYear?.id) : [],
    [user, db.teachers, db.classes, db.lessonSchedules, activeYear],
  );
  const [tab, setTab] = useUrlTab(TABS, "timetable");
  const [classId, setClassId] = useState("");
  const [levelId, setLevelId] = useState<string | undefined>(undefined);
  const [scoreEdit, setScoreEdit] = useState<ScoreDraft | null>(quick?.action === "scores" ? { studentId: "", subject: "", coursework: "", exam: "" } : null);
  const [busy, setBusy] = useState(false);
  useQuickDone(quick, !!scoreEdit);

  const effectiveClassId = assignedClasses.some((schoolClass) => schoolClass.id === classId) ? classId : assignedClasses[0]?.id ?? "";
  const className = (id: string, level?: string) => {
    const schoolClass = db.classes.find((candidate) => candidate.id === id);
    const levelName = schoolClass?.sublevels?.find((candidate) => candidate.id === level)?.name;
    return schoolClass ? `${schoolClass.name}${levelName ? ` — ${levelName}` : ""}` : "—";
  };
  const studentName = (id: string) => db.students.find((student) => student.id === id)?.fullName ?? "—";
  const classLessons = assignedLessons.filter((lesson) => lesson.classId === effectiveClassId && (!levelId || !lesson.level_id || lesson.level_id === levelId));
  const subjects = [...new Set(classLessons.map((lesson) => lesson.subject))];
  const roster = db.students.filter((student) => student.status === "active" && student.enrollments.some((enrollment) => enrollment.classId === effectiveClassId && enrollment.academicYearId === activeYear?.id && enrollment.status === "enrolled") && inLevel(student.level_id, levelId));
  const ranked = useMemo(
    () => activeYear && effectiveClassId ? rankClass(db.assessments, effectiveClassId, activeYear.id, levelId) : [],
    [db.assessments, effectiveClassId, activeYear, levelId],
  );
  const sortedLessons = [...assignedLessons].sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.start.localeCompare(b.start));
  const scoreDraft = scoreEdit ? { coursework: Number(scoreEdit.coursework), exam: Number(scoreEdit.exam) } : null;

  const openScore = () => setScoreEdit({ studentId: "", subject: subjects[0] ?? "", coursework: "", exam: "" });
  const changeScoreSelection = (patch: Partial<Pick<ScoreDraft, "studentId" | "subject">>) => {
    if (!scoreEdit) return;
    const next = { ...scoreEdit, ...patch };
    const existing = db.assessments.find((assessment) => assessment.studentId === next.studentId && assessment.classId === effectiveClassId && assessment.academicYearId === activeYear?.id && assessment.subject === next.subject && inLevel(assessment.level_id, levelId));
    setScoreEdit({ ...next, coursework: existing ? String(existing.coursework) : "", exam: existing ? String(existing.exam) : "" });
  };
  const saveScore = async () => {
    if (!scoreEdit || !scoreDraft || !activeYear || busy) return;
    if (!scoreEdit.studentId || !scoreEdit.subject || !validScore(scoreDraft)) { toast.error(e.scoreInvalid); return; }
    const student = db.students.find((candidate) => candidate.id === scoreEdit.studentId);
    const selectedLevel = levelId ?? student?.level_id;
    setBusy(true);
    try {
      const result = await submitOrQueue({ kind: "assessment_save", data: {
        ...scoreDraft,
        subject: scoreEdit.subject,
        studentId: scoreEdit.studentId,
        classId: effectiveClassId,
        academicYearId: activeYear.id,
        ...(selectedLevel ? { level_id: selectedLevel } : {}),
      } }, `${e.addScore} — ${studentName(scoreEdit.studentId)} — ${scoreEdit.subject}`);
      if (!result.ok) { toast.error(result.error); return; }
      toast.success(result.queued ? e.queued : e.saved);
      setScoreEdit(null);
    } catch { toast.error(t.students.failed); } finally { setBusy(false); }
  };

  const editor = scoreEdit && scoreDraft ? (
    <Editor title={`${e.addScore} · ${className(effectiveClassId, levelId)}`} close={() => { if (!busy) setScoreEdit(null); }} submit={saveScore} busy={busy}>
      {!assignedLessons.length && <p role="alert" className="rounded-xl bg-accent p-3 text-sm text-navy">{e.noAssignedClasses}</p>}
      <Pick label={e.student} value={scoreEdit.studentId} onChange={(studentId) => changeScoreSelection({ studentId })} options={roster.map((student) => ({ id: student.id, name: student.fullName }))} />
      <Pick label={e.subject} value={scoreEdit.subject} onChange={(subject) => changeScoreSelection({ subject })} options={subjects.map((subject) => ({ id: subject, name: subject }))} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Text label={e.coursework} type="number" min={0} step="0.5" value={scoreEdit.coursework} onChange={(coursework) => setScoreEdit({ ...scoreEdit, coursework })} required />
        <Text label={e.exam} type="number" min={0} step="0.5" value={scoreEdit.exam} onChange={(exam) => setScoreEdit({ ...scoreEdit, exam })} required />
      </div>
      <p className={validScore(scoreDraft) ? "rounded-xl bg-accent p-3 text-sm font-semibold text-navy" : "rounded-xl bg-destructive/10 p-3 text-sm text-destructive"}>
        {validScore(scoreDraft) ? `${e.final}: ${finalScore(scoreDraft)}` : `${e.scoreInvalid} (${COURSEWORK_MAX} + ${EXAM_MAX})`}
      </p>
    </Editor>
  ) : null;

  if (quick) return editor;

  return <div className="min-w-0 pb-24 md:pb-6">
    <PageHeader title={tab === "timetable" ? e.teacherSchedule : e.teacherScores} description={e.teacherWorkspaceHint} icon={tab === "timetable" ? CalendarClock : NotebookPen} actions={tab === "scores" ? <Button data-testid="teacher-add-score" className="tap hidden min-h-11 md:inline-flex" onClick={openScore}><Plus className="h-4 w-4" />{e.addScore}</Button> : undefined} />
    <div className="mb-4"><TabPills tabs={TABS} value={tab} onChange={setTab} label={e.teacherWorkspace} labels={{ timetable: de.timetable, scores: de.scores }} /></div>
    {tab === "timetable" ? <section data-testid="teacher-schedule-view">
      <p className="mb-3 rounded-xl bg-accent p-3 text-sm text-navy">{e.customTime}</p>
      <Records headers={[e.dayTime, e.classLevel, e.subject, e.room]} emptyTitle={e.noAssignedLessons} rows={sortedLessons.map((lesson) => ({
        id: lesson.id,
        cells: [`${e.days[lesson.day]} · ${lesson.start}–${lesson.end}`, className(lesson.classId, lesson.level_id), lesson.subject, lesson.room || "—"],
      }))} />
    </section> : <section data-testid="teacher-scores-view">
      <p className="mb-3 rounded-xl bg-accent p-3 text-sm text-navy">{e.scoreRule}</p>
      <div className="mb-3 grid max-w-2xl gap-3 sm:grid-cols-2">
        <Field label={e.selectClass}><select aria-label={e.selectClass} className={selectClass} value={effectiveClassId} onChange={(event) => { setClassId(event.target.value); setLevelId(undefined); }}>{assignedClasses.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>)}</select></Field>
        <LevelPick classes={db.classes} classId={effectiveClassId} value={levelId} onChange={setLevelId} />
      </div>
      <Records headers={[e.rank, e.student, e.average, e.level, e.subjects]} emptyTitle={e.noScores} rows={ranked.map((row) => ({
        id: row.studentId,
        cells: [String(row.rank), studentName(row.studentId), String(row.average), e.levels[row.level], String(row.subjects)],
      }))} />
    </section>}
    {tab === "scores" && <Fab label={e.addScore} onClick={openScore} />}
    {editor}
  </div>;
}

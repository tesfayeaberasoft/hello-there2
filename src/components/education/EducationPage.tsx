import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, GraduationCap, NotebookPen, Plus, Trash2, UserRound } from "lucide-react";
import { useDb } from "@/stores/db";
import { useCan } from "@/hooks/use-session";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { RequirePerm } from "@/components/common/RequirePerm";
import { Fab } from "@/components/common/Fab";
import { Field } from "@/components/common/Field";
import { Button } from "@/components/ui/button";
import { Editor, Pick, Records, TabPills, Text, selectClass } from "@/components/finance/ModuleUi";
import { COURSEWORK_MAX, EXAM_MAX, finalScore, findScheduleConflict, rankClass, teacherAttendanceSummary, validScore, type ScheduleError } from "@/lib/rules/education";
import type { Gender, TeacherSessionStatus, TeacherStatus, Weekday } from "@/types/models";
import { t } from "@/i18n";
import { useUrlTab } from "@/hooks/use-url-tab";
import { BackToDashboard, OverviewCard, QuickActions, SectionLinks } from "@/components/dept/DeptUi";
import { ClipboardCheck } from "lucide-react";

const e = t.phase2.education;
const c = t.phase2.common;
const TABS = ["dashboard", "teachers", "timetable", "attendance", "scores"] as const;
const de = t.phase2.deptNav.education;
type Tab = (typeof TABS)[number];
const DAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const SESSION: TeacherSessionStatus[] = ["completed", "absent", "late"];
const today = () => new Date().toISOString().slice(0, 10);

type TeacherDraft = { id?: string; fullName: string; phone: string; gender: Gender; status: TeacherStatus; classIds: string[]; joinDate: string };
type LessonDraft = { id?: string; classId: string; teacherId: string; subject: string; day: Weekday; start: string; end: string; room: string };

export function EducationPage() {
  return <RequirePerm perm="education.view"><Education /></RequirePerm>;
}

function Education() {
  const teachers = useDb((s) => s.teachers);
  const lessons = useDb((s) => s.lessonSchedules);
  const records = useDb((s) => s.teacherAttendance);
  const assessments = useDb((s) => s.assessments);
  const classes = useDb((s) => s.classes);
  const years = useDb((s) => s.academicYears);
  const students = useDb((s) => s.students);
  const tenantId = useDb((s) => s.tenantId);
  const manage = useCan("education.manage");
  const activeYear = years.find((y) => y.status === "active") ?? years[0];
  const yearClasses = classes.filter((x) => !activeYear || x.academicYearId === activeYear.id);
  const [tab, setTab] = useUrlTab(TABS, "dashboard");
  const [day, setDay] = useState<Weekday>("sun");
  const [classId, setClassId] = useState(yearClasses[0]?.id ?? "");
  const [teacherEdit, setTeacherEdit] = useState<TeacherDraft | null>(null);
  const [lessonEdit, setLessonEdit] = useState<LessonDraft | null>(null);
  const [attEdit, setAttEdit] = useState<{ teacherId: string; date: string; status: TeacherSessionStatus } | null>(null);
  const [scoreEdit, setScoreEdit] = useState<{ studentId: string; subject: string; coursework: string; exam: string } | null>(null);

  const tName = (id: string) => teachers.find((x) => x.id === id)?.fullName ?? "—";
  const cName = (id: string) => classes.find((x) => x.id === id)?.name ?? "—";
  const sName = (id: string) => students.find((x) => x.id === id)?.fullName ?? "—";
  const summaries = useMemo(() => teachers.map((tc) => ({ tc, sum: teacherAttendanceSummary(records, tc.id) })), [teachers, records]);
  const ranked = useMemo(() => (activeYear && classId ? rankClass(assessments, classId, activeYear.id) : []), [assessments, classId, activeYear]);
  const scoredCount = new Set(assessments.filter((a) => a.academicYearId === activeYear?.id).map((a) => a.studentId)).size;

  const clash: { error: ScheduleError; withText?: string } | null = useMemo(() => {
    if (!lessonEdit || !activeYear || !lessonEdit.teacherId) return null;
    const r = findScheduleConflict({ ...lessonEdit, tenant_id: tenantId ?? "", academicYearId: activeYear.id }, lessons);
    if (!r) return null;
    return { error: r.error, ...(r.with ? { withText: `${r.with.subject} · ${cName(r.with.classId)} · ${r.with.start}–${r.with.end}` } : {}) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonEdit, lessons, activeYear, tenantId]);

  const saveTeacher = () => {
    if (!teacherEdit) return;
    const res = useDb.getState().saveTeacher(teacherEdit);
    if (!res.ok) { toast.error(res.error); return; }
    toast.success(e.saved); setTeacherEdit(null);
  };
  const saveLesson = () => {
    if (!lessonEdit || !activeYear) return;
    if (!lessonEdit.classId || !lessonEdit.teacherId || !lessonEdit.subject.trim()) { toast.error(t.validation.required); return; }
    const cls = classes.find((x) => x.id === lessonEdit.classId);
    const res = useDb.getState().saveSchedule({ ...lessonEdit, academicYearId: activeYear.id, ...(cls?.division_id ? { division_id: cls.division_id } : {}), ...(cls?.level_id ? { level_id: cls.level_id } : {}) });
    if (!res.ok) { toast.error(e.errors[res.error as ScheduleError] ?? res.error); return; }
    toast.success(e.saved); setLessonEdit(null);
  };
  const saveAtt = () => {
    if (!attEdit) return;
    const res = useDb.getState().recordTeacherAttendance(attEdit);
    if (!res.ok) { toast.error(res.error); return; }
    toast.success(e.saved); setAttEdit(null);
  };
  const scoreDraft = scoreEdit ? { coursework: Number(scoreEdit.coursework), exam: Number(scoreEdit.exam) } : null;
  const saveScore = () => {
    if (!scoreEdit || !scoreDraft || !activeYear) return;
    if (!validScore(scoreDraft)) { toast.error(e.scoreInvalid); return; }
    const res = useDb.getState().saveAssessment({ ...scoreDraft, subject: scoreEdit.subject, studentId: scoreEdit.studentId, classId, academicYearId: activeYear.id });
    if (!res.ok) { toast.error(res.error); return; }
    toast.success(e.saved); setScoreEdit(null);
  };

  const create: Partial<Record<Tab, { label: string; run: () => void }>> & Record<Exclude<Tab, "dashboard">, { label: string; run: () => void }> = {
    teachers: { label: e.addTeacher, run: () => setTeacherEdit({ fullName: "", phone: "", gender: "M", status: "active", classIds: [], joinDate: today() }) },
    timetable: { label: e.addLesson, run: () => setLessonEdit({ classId: yearClasses[0]?.id ?? "", teacherId: "", subject: "", day, start: "08:00", end: "09:00", room: "" }) },
    attendance: { label: e.record, run: () => setAttEdit({ teacherId: teachers[0]?.id ?? "", date: today(), status: "completed" }) },
    scores: { label: e.addScore, run: () => setScoreEdit({ studentId: "", subject: "", coursework: "", exam: "" }) },
  };

  const action = create[tab] ?? create.teachers;
  const todayDay = DAYS[new Date().getDay()] ?? "sun";
  const todayLessons = lessons.filter((l) => l.day === todayDay && l.academicYearId === activeYear?.id).sort((a, b) => a.start.localeCompare(b.start));
  const flagged = summaries.filter((x) => x.sum.flagged);
  const roster = students.filter((s) => s.status === "active" && (s.classId === classId || s.enrollments.some((x) => x.classId === classId)));

  return (
    <div className="pb-24 md:pb-6">
      {tab !== "dashboard" && <BackToDashboard to="/education" />}
      <PageHeader title={tab === "dashboard" ? de.home : de[tab]} description={tab === "dashboard" ? e.description : e.views[tab]} icon={NotebookPen} actions={manage && tab !== "dashboard" ? <Button className="tap hidden min-h-11 md:inline-flex" onClick={action.run}><Plus className="h-4 w-4" />{action.label}</Button> : undefined} />

      {tab === "dashboard" && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label={e.activeTeachers} value={`${teachers.filter((x) => x.status === "active").length} / ${teachers.length}`} icon={UserRound} />
            <StatCard label={e.lessons} value={lessons.filter((l) => l.academicYearId === activeYear?.id).length} icon={CalendarClock} />
            <StatCard label={e.flaggedTeachers} value={flagged.length} icon={AlertTriangle} />
            <StatCard label={e.scored} value={scoredCount} icon={GraduationCap} />
          </div>
          {manage && <QuickActions actions={[
            { label: e.quick.teacher, icon: UserRound, run: create.teachers.run },
            { label: e.quick.lesson, icon: CalendarClock, run: create.timetable.run },
            { label: e.quick.attendance, icon: ClipboardCheck, run: create.attendance.run },
            { label: e.quick.score, icon: GraduationCap, run: create.scores.run },
          ]} />}
          <div className="mb-5 grid gap-3 lg:grid-cols-2">
            <OverviewCard title={e.todayLessons}>
              {todayLessons.length === 0 ? <p className="text-sm text-muted-foreground">{e.noToday}</p> : (
                <ul className="space-y-2">{todayLessons.slice(0, 5).map((l) => (
                  <li key={l.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 text-sm"><span className="font-semibold text-navy">{l.start}–{l.end}</span><span className="min-w-0 truncate">{l.subject} · {cName(l.classId)} · {tName(l.teacherId)}</span></li>
                ))}</ul>
              )}
            </OverviewCard>
            <OverviewCard title={e.flaggedList}>
              {flagged.length === 0 ? <p className="text-sm text-muted-foreground">{e.noFlagged}</p> : (
                <ul className="space-y-2">{flagged.slice(0, 5).map(({ tc, sum }) => (
                  <li key={tc.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-sm"><span className="min-w-0 truncate">{tc.fullName}</span><StatusBadge label={`${e.absent}: ${sum.absent}`} tone="danger" /></li>
                ))}</ul>
              )}
            </OverviewCard>
          </div>
          <SectionLinks to="/education" items={[
            { tab: "teachers", label: de.teachers, hint: e.views.teachers, icon: UserRound },
            { tab: "timetable", label: de.timetable, hint: e.views.timetable, icon: CalendarClock },
            { tab: "attendance", label: de.attendance, hint: e.views.attendance, icon: ClipboardCheck },
            { tab: "scores", label: de.scores, hint: e.views.scores, icon: GraduationCap },
          ]} />
        </>
      )}

      {tab === "teachers" && (
        <Records headers={[e.name, e.code, e.classes, e.status]} emptyTitle={e.noTeachers}
          rows={teachers.map((tc) => ({
            id: tc.id,
            ...(manage ? { onOpen: () => setTeacherEdit({ id: tc.id, fullName: tc.fullName, phone: tc.phone, gender: tc.gender, status: tc.status, classIds: tc.classIds, joinDate: tc.joinDate }) } : {}),
            cells: [tc.fullName, tc.code, tc.classIds.map(cName).join("፣ ") || "—", <StatusBadge label={e.statuses[tc.status]} tone={tc.status === "active" ? "success" : "muted"} />],
          }))} />
      )}

      {tab === "timetable" && (
        <>
          <p className="mb-3 rounded-xl bg-accent p-3 text-sm text-navy">{e.clashRule}</p>
          <div className="mb-3"><TabPills tabs={DAYS} value={day} onChange={setDay} label={e.day} labels={e.days} /></div>
          <Records headers={[e.start, e.subject, e.class, e.teacher, e.room]} emptyTitle={e.noLessons} list={[0, 1, 2, 3]}
            rows={lessons.filter((l) => l.day === day && l.academicYearId === activeYear?.id).sort((a, b) => a.start.localeCompare(b.start)).map((l) => ({
              id: l.id,
              ...(manage ? { onOpen: () => setLessonEdit({ id: l.id, classId: l.classId, teacherId: l.teacherId, subject: l.subject, day: l.day, start: l.start, end: l.end, room: l.room }) } : {}),
              cells: [`${l.start}–${l.end}`, l.subject, cName(l.classId), tName(l.teacherId), l.room || "—"],
            }))} />
        </>
      )}

      {tab === "attendance" && (
        <Records headers={[e.teacher, e.completed, e.absent, e.status]} emptyTitle={e.noTeachers}
          rows={summaries.map(({ tc, sum }) => ({
            id: tc.id,
            ...(manage ? { onOpen: () => setAttEdit({ teacherId: tc.id, date: today(), status: "completed" }) } : {}),
            cells: [tc.fullName, `${sum.completed} / ${sum.total}`, `${sum.absent} · ${e.late}: ${sum.late}`, <StatusBadge label={sum.flagged ? e.flagged : e.ok} tone={sum.flagged ? "danger" : "success"} />],
          }))} />
      )}

      {tab === "scores" && (
        <>
          <p className="mb-3 rounded-xl bg-accent p-3 text-sm text-navy">{e.scoreRule}</p>
          <div className="mb-3 max-w-sm"><Field label={e.selectClass}><select aria-label={e.selectClass} className={selectClass} value={classId} onChange={(ev) => setClassId(ev.target.value)}>{yearClasses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field></div>
          <Records headers={[e.rank, e.student, e.average, e.level, e.subjects]} emptyTitle={e.noScores}
            rows={ranked.map((r) => ({ id: r.studentId, cells: [String(r.rank), sName(r.studentId), String(r.average), e.levels[r.level], String(r.subjects)] }))} />
        </>
      )}

      {manage && tab !== "dashboard" && <Fab label={action.label} onClick={action.run} />}

      {teacherEdit && (
        <Editor title={teacherEdit.id ? e.editTeacher : e.addTeacher} close={() => setTeacherEdit(null)} submit={saveTeacher} busy={false}>
          <Text label={e.name} value={teacherEdit.fullName} onChange={(v) => setTeacherEdit({ ...teacherEdit, fullName: v })} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Text label={e.phone} type="tel" value={teacherEdit.phone} onChange={(v) => setTeacherEdit({ ...teacherEdit, phone: v })} />
            <Field label={e.gender}><select className={selectClass} value={teacherEdit.gender} onChange={(ev) => setTeacherEdit({ ...teacherEdit, gender: ev.target.value as Gender })}><option value="M">{c.M}</option><option value="F">{c.F}</option></select></Field>
            <Field label={e.status}><select className={selectClass} value={teacherEdit.status} onChange={(ev) => setTeacherEdit({ ...teacherEdit, status: ev.target.value as TeacherStatus })}><option value="active">{e.statuses.active}</option><option value="inactive">{e.statuses.inactive}</option></select></Field>
            <Text label={e.joinDate} type="date" value={teacherEdit.joinDate} onChange={(v) => setTeacherEdit({ ...teacherEdit, joinDate: v })} />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-navy">{e.classes}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {yearClasses.map((x) => (
                <label key={x.id} className="tap flex min-h-11 min-w-0 items-center gap-2 rounded-xl border px-3 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={teacherEdit.classIds.includes(x.id)} onChange={(ev) => setTeacherEdit({ ...teacherEdit, classIds: ev.target.checked ? [...teacherEdit.classIds, x.id] : teacherEdit.classIds.filter((i) => i !== x.id) })} />
                  <span className="min-w-0 truncate">{x.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </Editor>
      )}

      {lessonEdit && (
        <Editor title={lessonEdit.id ? e.editLesson : e.addLesson} close={() => setLessonEdit(null)} submit={saveLesson} busy={false}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Pick label={e.class} value={lessonEdit.classId} onChange={(v) => setLessonEdit({ ...lessonEdit, classId: v })} options={yearClasses} />
            <Pick label={e.teacher} value={lessonEdit.teacherId} onChange={(v) => setLessonEdit({ ...lessonEdit, teacherId: v })} options={teachers.filter((x) => x.status === "active").map((x) => ({ id: x.id, name: x.fullName }))} />
            <Text label={e.subject} value={lessonEdit.subject} onChange={(v) => setLessonEdit({ ...lessonEdit, subject: v })} required />
            <Field label={e.day}><select className={selectClass} value={lessonEdit.day} onChange={(ev) => setLessonEdit({ ...lessonEdit, day: ev.target.value as Weekday })}>{DAYS.map((d) => <option key={d} value={d}>{e.days[d]}</option>)}</select></Field>
            <Text label={e.start} type="time" value={lessonEdit.start} onChange={(v) => setLessonEdit({ ...lessonEdit, start: v })} />
            <Text label={e.end} type="time" value={lessonEdit.end} onChange={(v) => setLessonEdit({ ...lessonEdit, end: v })} />
            <Text label={e.room} value={lessonEdit.room} onChange={(v) => setLessonEdit({ ...lessonEdit, room: v })} />
          </div>
          {clash && (
            <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              <p className="font-semibold">{e.errors[clash.error]}</p>
              {clash.withText && <p className="mt-1 break-words">{e.clashWith}: {clash.withText}</p>}
            </div>
          )}
          {lessonEdit.id && manage && (
            <Button type="button" variant="outline" className="tap min-h-11 w-full text-destructive" onClick={() => { useDb.getState().removeSchedule(lessonEdit.id!); setLessonEdit(null); toast.success(e.saved); }}><Trash2 className="h-4 w-4" />{e.removeLesson}</Button>
          )}
        </Editor>
      )}

      {attEdit && (
        <Editor title={e.record} close={() => setAttEdit(null)} submit={saveAtt} busy={false}>
          <Pick label={e.teacher} value={attEdit.teacherId} onChange={(v) => setAttEdit({ ...attEdit, teacherId: v })} options={teachers.map((x) => ({ id: x.id, name: x.fullName }))} />
          <Text label={e.date} type="date" value={attEdit.date} onChange={(v) => setAttEdit({ ...attEdit, date: v })} />
          <Field label={e.status}><select className={selectClass} value={attEdit.status} onChange={(ev) => setAttEdit({ ...attEdit, status: ev.target.value as TeacherSessionStatus })}>{SESSION.map((s) => <option key={s} value={s}>{e.sessionStatus[s]}</option>)}</select></Field>
        </Editor>
      )}

      {scoreEdit && scoreDraft && (
        <Editor title={`${e.addScore} · ${cName(classId)}`} close={() => setScoreEdit(null)} submit={saveScore} busy={false}>
          <Pick label={e.student} value={scoreEdit.studentId} onChange={(v) => setScoreEdit({ ...scoreEdit, studentId: v })} options={roster.map((s) => ({ id: s.id, name: s.fullName }))} />
          <Text label={e.subject} value={scoreEdit.subject} onChange={(v) => setScoreEdit({ ...scoreEdit, subject: v })} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Text label={e.coursework} type="number" min={0} step="0.5" value={scoreEdit.coursework} onChange={(v) => setScoreEdit({ ...scoreEdit, coursework: v })} required />
            <Text label={e.exam} type="number" min={0} step="0.5" value={scoreEdit.exam} onChange={(v) => setScoreEdit({ ...scoreEdit, exam: v })} required />
          </div>
          <p className={validScore(scoreDraft) ? "rounded-xl bg-accent p-3 text-sm font-semibold text-navy" : "rounded-xl bg-destructive/10 p-3 text-sm text-destructive"}>
            {validScore(scoreDraft) ? `${e.final}: ${finalScore(scoreDraft)}` : `${e.scoreInvalid} (${COURSEWORK_MAX} + ${EXAM_MAX})`}
          </p>
        </Editor>
      )}
    </div>
  );
}

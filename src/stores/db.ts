import type { Phase3Record } from "@/types/phase3";
import { seedPhase3 } from "@/lib/rules/phase3-seed";
import { phase3Error, nextDocumentVersion, moduleForKind as moduleForRecord, messagePublished, audienceIncludes } from "@/lib/rules/phase3";
import { classOrganization, organizationError, upgradeOrganization } from "@/lib/rules/organization";
import { can } from "@/lib/permissions";
import { credentialError, generateTempPassword } from "@/lib/rules/accounts";
import { upgradeSchoolDomain } from "@/lib/rules/domain-migration";
import { canSaveClass } from "@/lib/rules/school-domain";
import { canManageClasses } from "@/lib/rules/classes";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import * as seed from "@/data/mock";
import { t } from "@/i18n";
import { baseStudentUsername, isValidUsername, normalizeUsername, studentUsername, takenUsernames, uniqueUsername } from "@/lib/rules/student-username";
import { uuid } from "@/lib/format";
import { todayIso } from "@/lib/ethiopian-calendar";
import {
  buildReversal,
  effectForType,
  validateCorrection,
  type CorrectionError,
} from "@/lib/rules/finance";
import {
  allocatableForEvent,
  applyReturn,
  availableQuantity,
  validateReturn,
  type ReturnInput,
} from "@/lib/rules/assets";
import { attendanceScheduleOptions, attendanceSessionName, attendanceSource, attendanceRoster, findSessionConflict } from "@/lib/rules/attendance";
import type { AttendanceInput } from "@/services/api";
import { activatePhase2Samples } from "@/lib/rules/phase2-seed";
import { completeReportSamples, restoreReportSamples } from "@/lib/rules/report-seed";
import { findScheduleConflict, teacherCanEnterScore, validScore, type ScheduleDraft } from "@/lib/rules/education";
import { nextStudentCode } from "@/lib/rules/membership";
import type { StudentStatus, TeacherSessionStatus } from "@/types/models";
import { useAuth } from "./auth";
import { useTenant } from "./tenant";
import { usePlatform } from "./platform";
import { managerToUser } from "@/lib/rules/schools";
import {
  DEFAULT_TENANT_ID,
  DEFAULT_TENANT_SLUG,
  isDemoTenant,
  LEGACY_DB_KEY,
  tenantDbKey,
} from "@/lib/rules/tenant-data";
import type { School } from "@/types/tenant";
import type {
  AcademicYear,
  Account,
  Announcement,
  AppNotification,
  ArtsProgram,
  Asset,
  AssetCategory,
  AssetIssue,
  AssetMaintenance,
  AttendanceRecord,
  AttendanceSession,
  AuditLog,
  Contribution,
  Department,
  EducationalDivision,
  EducationalLevel,
  OrganizationChange,
  DepartmentMember,
  DevProject,
  EventAllocation,
  FinanceCategory,
  Mezmur,
  PaymentMethod,
  PracticeSchedule,
  ProgressReport,
  SchoolClass,
  SchoolEvent,
  Student,
  SystemSettings,
  Task,
  TaskStatus,
  Transaction,
  User,
  Teacher,
  LessonSchedule,
  TeacherAttendance,
  Assessment,
  RoleHolder,
} from "@/types/models";

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T,>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

const correctionMessage: Record<CorrectionError, string> = {
  not_verified: t.errors.notVerified,
  already_reversed: t.errors.alreadyReversed,
  is_correction: t.errors.isCorrection,
  reason_required: t.errors.reasonRequired,
  amount_invalid: t.errors.amountInvalid,
};

export interface DbData {
  phase3Records: Phase3Record[];
  users: User[];
  academicYears: AcademicYear[];
  classes: SchoolClass[];
  students: Student[];
  attendanceSessions: AttendanceSession[];
  accounts: Account[];
  financeCategories: FinanceCategory[];
  transactions: Transaction[];
  contributions: Contribution[];
  assetCategories: AssetCategory[];
  assets: Asset[];
  assetIssues: AssetIssue[];
  assetMaintenance: AssetMaintenance[];
  eventAllocations: EventAllocation[];
  departments: Department[];
  divisions: EducationalDivision[];
  levels: EducationalLevel[];
  departmentMembers: DepartmentMember[];
  devProjects: DevProject[];
  progressReports: ProgressReport[];
  mezmurs: Mezmur[];
  practiceSchedules: PracticeSchedule[];
  artsPrograms: ArtsProgram[];
  events: SchoolEvent[];
  tasks: Task[];
  announcements: Announcement[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
  teachers: Teacher[];
  lessonSchedules: LessonSchedule[];
  teacherAttendance: TeacherAttendance[];
  assessments: Assessment[];
  roleHolders: RoleHolder[];
  settings: SystemSettings;
}

export function seedData(): DbData {
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const data: DbData = clone({
    phase3Records: [],
    users: seed.users,
    academicYears: seed.academicYears,
    classes: seed.classes,
    students: seed.students,
    attendanceSessions: seed.attendanceSessions,
    accounts: seed.accounts,
    financeCategories: seed.financeCategories,
    transactions: seed.transactions,
    contributions: seed.contributions,
    assetCategories: seed.assetCategories,
    assets: seed.assets,
    assetIssues: seed.assetIssues,
    assetMaintenance: seed.assetMaintenance,
    eventAllocations: seed.eventAllocations,
    departments: seed.departments,
    divisions: [],
    levels: [],
    departmentMembers: seed.departmentMembers,
    devProjects: seed.devProjects,
    progressReports: seed.progressReports,
    mezmurs: seed.mezmurs,
    practiceSchedules: seed.practiceSchedules,
    artsPrograms: seed.artsPrograms,
    events: seed.events,
    tasks: seed.tasks,
    announcements: seed.announcements,
    notifications: seed.notifications,
    auditLogs: seed.auditLogs,
    teachers: [],
    lessonSchedules: [],
    teacherAttendance: [],
    assessments: [],
    roleHolders: [],
    settings: seed.defaultSettings,
  });
  delete (data as Partial<DbData>).divisions;
  delete (data as Partial<DbData>).levels;
  upgradeOrganization(data, DEFAULT_TENANT_ID);
  delete (data as Partial<DbData>).phase3Records;
  seedPhase3(data, DEFAULT_TENANT_ID);
  return data;
}

/**
 * Starting records for a school. Only Baja (and legacy null scope) receives the pre-seeded legacy
 * sample dataset and sample users; every other school starts clean with 3 default classes and its manager.
 */
function rawTenantSeedData(
  school: (Pick<School, "slug" | "schoolName"> & Partial<Pick<School, "id">>) | null | undefined,
  manager?: User,
): DbData {
  const base = seedData();
  const tenantId = school?.id ?? DEFAULT_TENANT_ID;
  if (!school) {
    return {
      ...base,
      users: base.users.map((u) => ({ ...u, tenantId })),
    };
  }
  const settings = { ...base.settings, schoolName: school.schoolName };
  if (isDemoTenant(school.slug)) {
    const users = base.users.map((u) => ({ ...u, tenantId }));
    if (manager && !users.some((u) => u.id === manager.id)) {
      users.push({ ...manager, tenantId });
    }
    return { ...base, users, settings };
  }
  const activeYear = base.academicYears.find((y) => y.status === "active") ?? base.academicYears[0];
  return {
    ...base,
    phase3Records: [],
    users: manager ? [{ ...manager, tenantId }] : [],
    classes: base.classes.map((c) => ({ ...c, academicYearId: activeYear?.id ?? c.academicYearId, teacherIds: [] })),
    students: [],
    attendanceSessions: [],
    accounts: [],
    transactions: [],
    contributions: [],
    assets: [],
    assetIssues: [],
    assetMaintenance: [],
    eventAllocations: [],
    departments: [],
    departmentMembers: [],
    devProjects: [],
    progressReports: [],
    mezmurs: [],
    practiceSchedules: [],
    artsPrograms: [],
    events: [],
    tasks: [],
    announcements: [],
    notifications: [],
    auditLogs: [],
    settings,
  };
}

/** Remove untouched generic department samples that older versions seeded into non-demo schools. */
export function stripGenericPhase3Samples(data: Partial<DbData>, tenantId: string): void {
  if (!Array.isArray(data.phase3Records)) return;
  data.phase3Records = data.phase3Records.filter(r => !(r.id.startsWith(`${tenantId}-p3-`) && r.version === 1 && r.versions.length === 0 && r.updatedAt === r.createdAt));
}

export function tenantSeedData(school: (Pick<School, "slug" | "schoolName"> & Partial<Pick<School, "id">>) | null | undefined, manager?: User): DbData {
  const data = rawTenantSeedData(school, manager);
  const tenantId = school?.id ?? DEFAULT_TENANT_ID;
  data.divisions = data.divisions.map(d => ({ ...d, tenant_id: tenantId }));
  data.levels = data.levels.map(l => ({ ...l, tenant_id: tenantId }));
  upgradeOrganization(data, tenantId);
  activatePhase2Samples(data, tenantId);
  delete (data as Partial<DbData>).phase3Records;
  // Only demo schools get department samples; a new school's ግንኙነት/ኪነ-ጥበብ/መዝሙር/ጸሐፊ lists start empty.
  if (school && !isDemoTenant(school.slug)) data.phase3Records = [];
  else seedPhase3(data, tenantId);
  if (school && isDemoTenant(school.slug)) completeReportSamples(data, tenantId, school.slug);
  return data;
}

/** Storage key of the school whose records are currently loaded. */
let activeDbKey = LEGACY_DB_KEY;
/** Slug of the school whose storage slot is currently targeted (used during rehydrate/migrate). */
let activeDbSlug: string | null = null;

export type NewStudent = Omit<Student, "id" | "code" | "enrollments" | "status" | "joinDate"> &
  Partial<Pick<Student, "joinDate">>;

export interface NewTransaction {
  type: "Income" | "Expense";
  accountId: string;
  categoryId: string;
  amount: number;
  date: string;
  description: string;
  paymentMethod: PaymentMethod;
  receiptNo?: string;
  receiptFile?: string;
  eventId?: string;
  projectId?: string;
  contributorId?: string;
  clientUuid?: string;
}

export interface Promotion {
  studentId: string;
  toClassId: string;
  status: "promoted" | "repeated" | "graduated";
}

interface DbActions {
  /** Slug of the school whose records are loaded (null = legacy single-school demo). Not persisted. */
  tenantSlug: string | null;
  /** Tenant ID of the school whose records are loaded (null = legacy single-school demo). Not persisted. */
  tenantId: string | null;
  /** Loads the given school's own records (or a fresh dataset), so nothing crosses schools. */
  activateTenant: (school: School | null, manager?: User) => void;
  resetDemo: () => void;
  restoreReportDemo: () => boolean;
  savePhase3: (record: Phase3Record) => Result<Phase3Record>;
  markPhase3Read: (id: string) => Result;
  logAudit: (module: string, action: string, entity: string, entityId: string, details: string) => void;

  // Users & admin
  addUser: (u: Omit<User, "id" | "failedLogins" | "createdAt">) => Result<User>;
  updateUser: (id: string, patch: Partial<User>) => void;
  toggleUserActive: (id: string) => void;
  /** Returns the one-time temporary password; it is shown once and never stored. */
  resetPassword: (id: string) => string;
  /** Chairperson sets (or replaces) a staff member's username and password; clears the pending state. */
  setUserCredentials: (id: string, username: string, password: string) => Result;
  /** Suspend (false) or reactivate (true) a student and their linked sign-in account. */
  setStudentActive: (id: string, active: boolean) => void;
  bulkCreateStudentAccounts: (studentIds: string[]) => Result<number>;
  addAcademicYear: (y: Omit<AcademicYear, "id" | "status">) => void;
  activateAcademicYear: (id: string) => void;
  closeAcademicYear: (id: string) => Result;
  updateAcademicYear: (id: string, patch: Partial<Omit<AcademicYear, "id" | "status">>) => void;
  updateSettings: (patch: Partial<SystemSettings>) => void;
  runBackup: () => void;

  // Students & classes
  /** withAccount=false registers the member without an online login (created later on demand). */
  registerStudent: (s: NewStudent, opts?: { withAccount?: boolean }) => Result<Student>;
  /** Creates the online login for an already-registered student; returns the one-time password. */
  createStudentLogin: (studentId: string, username?: string) => Result<{ username: string; password: string }>;
  setStudentStatus: (id: string, status: StudentStatus) => void;
  saveTeacher: (input: Omit<Teacher, "id" | "tenant_id" | "code"> & { id?: string }) => Result<Teacher>;
  saveSchedule: (input: Omit<LessonSchedule, "id" | "tenant_id"> & { id?: string }) => Result<LessonSchedule>;
  removeSchedule: (id: string) => void;
  recordTeacherAttendance: (input: { teacherId: string; date: string; status: TeacherSessionStatus; scheduleId?: string }) => Result;
  saveAssessment: (input: Omit<Assessment, "id" | "tenant_id">) => Result<Assessment>;
  saveRoleHolder: (input: Omit<RoleHolder, "id" | "tenant_id"> & { id?: string }) => Result<RoleHolder>;
  updateStudent: (id: string, patch: Partial<Student>) => void;
  importStudents: (rows: NewStudent[]) => Result<number>;
  promoteStudents: (toYearId: string, promotions: Promotion[]) => Result<number>;
  addClass: (c: Omit<SchoolClass, "id">) => void;
  updateClass: (id: string, patch: Partial<SchoolClass>) => void;
  /** Idempotent create-or-update by id; chairperson only. */
  saveClass: (c: SchoolClass) => Result<null>;

  // Attendance
  submitAttendance: (input: AttendanceInput) => Result<AttendanceSession>;
  correctAttendance: (sessionId: string, records: AttendanceRecord[], reason: string) => Result;

  // Finance
  addTransaction: (input: NewTransaction) => Result<Transaction>;
  verifyTransaction: (id: string) => Result;
  rejectTransaction: (id: string, reason: string) => Result;
  reverseTransaction: (id: string, reason: string) => Result<Transaction>;
  adjustTransaction: (id: string, input: { amount: number; effect: 1 | -1; reason: string }) => Result<Transaction>;
  transferFunds: (input: { fromId: string; toId: string; amount: number; date: string; description: string }) => Result;
  addAccount: (a: Omit<Account, "id" | "storedBalance">) => void;
  addFinanceCategory: (c: Omit<FinanceCategory, "id">) => void;
  recordContribution: (input: { studentId: string; period: string; amount: number; accountId: string }) => Result;
  acknowledgeExpense: (id: string) => void;

  // Assets
  addAsset: (a: Omit<Asset, "id" | "code">) => void;
  updateAsset: (id: string, patch: Partial<Asset>) => void;
  addAssetCategory: (c: Omit<AssetCategory, "id">) => void;
  issueAsset: (input: Omit<AssetIssue, "id" | "returnedQuantity" | "damagedOnReturn" | "missingOnReturn" | "status">) => Result<AssetIssue>;
  returnAsset: (issueId: string, input: ReturnInput) => Result;
  recordDamage: (assetId: string, quantity: number, note: string) => Result;
  recordMissing: (assetId: string, quantity: number, note: string) => Result;
  addMaintenance: (m: Omit<AssetMaintenance, "id" | "status">) => Result;
  completeMaintenance: (id: string) => void;
  allocateToEvent: (eventId: string, assetId: string, quantity: number) => Result;
  removeAllocation: (id: string) => void;

  applyOrganizationChange: (change: OrganizationChange) => Result;

  // Departments, development, mezmur
  addDepartment: (d: Omit<Department, "id">) => void;
  addDepartmentMember: (m: Omit<DepartmentMember, "id">) => void;
  removeDepartmentMember: (id: string) => void;
  addProject: (p: Omit<DevProject, "id" | "spent" | "progress">) => void;
  updateProjectProgress: (projectId: string, progress: number, note: string) => void;
  updateProject: (id: string, patch: Partial<DevProject>) => void;
  addMezmur: (m: Omit<Mezmur, "id" | "createdAt">) => Mezmur;
  updateMezmur: (id: string, patch: Partial<Mezmur>) => void;
  addPractice: (p: Omit<PracticeSchedule, "id">) => void;
  addArtsProgram: (p: Omit<ArtsProgram, "id">) => void;
  updateArtsProgram: (id: string, patch: Partial<ArtsProgram>) => void;

  // Events, tasks, announcements
  addEvent: (e: Omit<SchoolEvent, "id">) => void;
  updateEvent: (id: string, patch: Partial<SchoolEvent>) => void;
  addTask: (tk: Omit<Task, "id" | "createdAt">) => void;
  updateTaskStatus: (id: string, status: TaskStatus) => void;
  addAnnouncement: (a: Omit<Announcement, "id" | "createdAt" | "readBy" | "authorId" | "authorName">) => void;
  markAnnouncementRead: (id: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: (ids: string[]) => void;
  pushNotification: (n: Omit<AppNotification, "id" | "createdAt" | "read">) => void;
}

export type DbState = DbData & DbActions;

function nowIso() {
  return new Date().toISOString().slice(0, 19);
}

function currentActor(users: User[]) {
  const id = useAuth.getState().userId ?? "system";
  const u = users.find((x) => x.id === id);
  return { id, name: u?.fullName ?? "ሥርዓት" };
}

const LEGACY_SEED_IDS = {
  users: new Set(seed.users.map((x) => x.id)),
  students: new Set(seed.students.map((x) => x.id)),
  attendanceSessions: new Set(seed.attendanceSessions.map((x) => x.id)),
  accounts: new Set(seed.accounts.map((x) => x.id)),
  transactions: new Set(seed.transactions.map((x) => x.id)),
  contributions: new Set(seed.contributions.map((x) => x.id)),
  assets: new Set(seed.assets.map((x) => x.id)),
  assetIssues: new Set(seed.assetIssues.map((x) => x.id)),
  assetMaintenance: new Set(seed.assetMaintenance.map((x) => x.id)),
  eventAllocations: new Set(seed.eventAllocations.map((x) => x.id)),
  departments: new Set(seed.departments.map((x) => x.id)),
  departmentMembers: new Set(seed.departmentMembers.map((x) => x.id)),
  devProjects: new Set(seed.devProjects.map((x) => x.id)),
  progressReports: new Set(seed.progressReports.map((x) => x.id)),
  mezmurs: new Set(seed.mezmurs.map((x) => x.id)),
  practiceSchedules: new Set(seed.practiceSchedules.map((x) => x.id)),
  artsPrograms: new Set(seed.artsPrograms.map((x) => x.id)),
  events: new Set(seed.events.map((x) => x.id)),
  tasks: new Set(seed.tasks.map((x) => x.id)),
  announcements: new Set(seed.announcements.map((x) => x.id)),
  notifications: new Set(seed.notifications.map((x) => x.id)),
  auditLogs: new Set(seed.auditLogs.map((x) => x.id)),
} as const;

function stripBajaSeedFromTenant(data: Partial<DbData>): void {
  const drop = <T extends { id: string }>(arr: T[], ids: ReadonlySet<string>): T[] =>
    arr.filter((x) => !ids.has(x.id));
  if (data.users) data.users = drop(data.users, LEGACY_SEED_IDS.users);
  if (data.classes) {
    data.classes = data.classes.map((c) => ({
      ...c,
      teacherIds: c.teacherIds.filter((id) => !LEGACY_SEED_IDS.users.has(id)),
    }));
  }
  if (data.students) data.students = drop(data.students, LEGACY_SEED_IDS.students);
  if (data.attendanceSessions) data.attendanceSessions = drop(data.attendanceSessions, LEGACY_SEED_IDS.attendanceSessions);
  if (data.accounts) data.accounts = drop(data.accounts, LEGACY_SEED_IDS.accounts);
  if (data.transactions) data.transactions = drop(data.transactions, LEGACY_SEED_IDS.transactions);
  if (data.contributions) data.contributions = drop(data.contributions, LEGACY_SEED_IDS.contributions);
  if (data.assets) data.assets = drop(data.assets, LEGACY_SEED_IDS.assets);
  if (data.assetIssues) data.assetIssues = drop(data.assetIssues, LEGACY_SEED_IDS.assetIssues);
  if (data.assetMaintenance) data.assetMaintenance = drop(data.assetMaintenance, LEGACY_SEED_IDS.assetMaintenance);
  if (data.eventAllocations) data.eventAllocations = drop(data.eventAllocations, LEGACY_SEED_IDS.eventAllocations);
  if (data.departments) data.departments = drop(data.departments, LEGACY_SEED_IDS.departments);
  if (data.departmentMembers) data.departmentMembers = drop(data.departmentMembers, LEGACY_SEED_IDS.departmentMembers);
  if (data.devProjects) data.devProjects = drop(data.devProjects, LEGACY_SEED_IDS.devProjects);
  if (data.progressReports) data.progressReports = drop(data.progressReports, LEGACY_SEED_IDS.progressReports);
  if (data.mezmurs) data.mezmurs = drop(data.mezmurs, LEGACY_SEED_IDS.mezmurs);
  if (data.practiceSchedules) data.practiceSchedules = drop(data.practiceSchedules, LEGACY_SEED_IDS.practiceSchedules);
  if (data.artsPrograms) data.artsPrograms = drop(data.artsPrograms, LEGACY_SEED_IDS.artsPrograms);
  if (data.events) data.events = drop(data.events, LEGACY_SEED_IDS.events);
  if (data.tasks) data.tasks = drop(data.tasks, LEGACY_SEED_IDS.tasks);
  if (data.announcements) data.announcements = drop(data.announcements, LEGACY_SEED_IDS.announcements);
  if (data.notifications) data.notifications = drop(data.notifications, LEGACY_SEED_IDS.notifications);
  if (data.auditLogs) data.auditLogs = drop(data.auditLogs, LEGACY_SEED_IDS.auditLogs);
}

/** Upgrades saved on-device data from older versions (v1 had a separate "admin" role). */
export function migrateDbData(persisted: unknown, version: number, tenantSlug: string | null = null): DbData {
  const data = (persisted ?? {}) as Partial<DbData>;
  if (version < 2) {
    const toManager = <T extends { role?: string }>(x: T): T => (x.role === "admin" ? { ...x, role: "manager" } : x);
    if (data.users) data.users = data.users.map(toManager);
    if (data.notifications) data.notifications = data.notifications.map(toManager);
    if (data.announcements) {
      data.announcements = data.announcements.map((a) =>
        a.targetType === "role" && a.targetIds.includes("admin")
          ? { ...a, targetIds: [...new Set(a.targetIds.map((id) => (id === "admin" ? "manager" : id)))] }
          : a,
      );
    }
  }
  if (version < 3) upgradeSchoolDomain(data);
  if (version < 4 && tenantSlug && !isDemoTenant(tenantSlug)) {
    stripBajaSeedFromTenant(data);
  }
  const tenantId = tenantSlug ? useTenant.getState().getSchool(tenantSlug)?.id ?? `school-${tenantSlug}` : DEFAULT_TENANT_ID;
  if (version < 5) upgradeOrganization(data, tenantId);
  // v6 adds per-school Phase 2 samples only where those lists are missing or empty.
  if (version < 6) activatePhase2Samples(data, tenantId);
  if (version < 7) seedPhase3(data, tenantId);
  if (version < 8) data.attendanceSessions = data.attendanceSessions?.map(session => {
    const role = data.users?.find(u => u.id === session.recordedBy)?.role;
    const source = attendanceSource({ ...session, ...(role ? { recordedByRole: role } : {}) });
    return { ...session, source, ...(role ? { recordedByRole: role } : {}), records: session.records.map(r => ({ ...r, source })) };
  }) ?? [];
  if (version < 10 && tenantSlug && !isDemoTenant(tenantSlug)) stripGenericPhase3Samples(data, tenantId);
  if (version < 9 && data.users) {
    data.users = data.users.map((u) => (u.tenantId ? u : { ...u, tenantId }));
  }
  return data as DbData;
}

export const useDb = create<DbState>()(
  persist(
    (set, get) => {
      const audit = (module: string, action: string, entity: string, entityId: string, details: string) => {
        const actor = currentActor(get().users);
        const log: AuditLog = {
          id: uuid(),
          userId: actor.id,
          userName: actor.name,
          module,
          action,
          entity,
          entityId,
          details,
          ip: "196.188.0.1",
          createdAt: nowIso(),
        };
        set((s) => ({ auditLogs: [log, ...s.auditLogs] }));
      };
      const nextRef = () => `ግብ-${String(get().transactions.length + 1).padStart(4, "0")}`;

      return {
        ...seedData(),
        tenantSlug: null,
        tenantId: null,
        activateTenant: (school, manager) => {
          const slug = school?.slug ?? null;
          const tid = school?.id ?? null;
          const nextKey = tenantDbKey(slug);
          if (get().tenantSlug === slug && get().tenantId === tid && activeDbKey === nextKey) {
            if (tid && get().users.some((u) => !u.tenantId)) {
              set((s) => ({ users: s.users.map((u) => (u.tenantId ? u : { ...u, tenantId: tid })) }));
            }
            if (manager && !get().users.some((u) => u.id === manager.id)) {
              set((s) => ({ users: [...s.users, { ...manager, ...(tid ? { tenantId: tid } : {}) }] }));
            }
            return;
          }
          activeDbKey = nextKey;
          activeDbSlug = slug;
          if (
            slug === DEFAULT_TENANT_SLUG &&
            typeof localStorage !== "undefined" &&
            localStorage.getItem(activeDbKey) === null
          ) {
            const legacyRaw = localStorage.getItem(LEGACY_DB_KEY);
            if (legacyRaw !== null) localStorage.setItem(activeDbKey, legacyRaw);
          }
          const saved = typeof localStorage !== "undefined" && localStorage.getItem(activeDbKey) !== null;
          if (saved) {
            // Synchronous for localStorage: replaces every record list with this school's saved copy.
            void useDb.persist.rehydrate();
            const prevSettings = get().settings;
            const unscopedUsers = tid !== null && get().users.some((u) => !u.tenantId);
            const needsBajaNameUpgrade =
              school &&
              isDemoTenant(school.slug) &&
              prevSettings.schoolName === "ቅዱስ ሚካኤል ሰንበት ትምህርት ቤት";
            set({
              tenantSlug: slug,
              tenantId: tid,
              ...(unscopedUsers ? { users: get().users.map((u) => (u.tenantId ? u : { ...u, tenantId: tid })) } : {}),
              ...(needsBajaNameUpgrade ? { settings: { ...prevSettings, schoolName: school.schoolName } } : {}),
            });
          } else {
            set({ ...tenantSeedData(school, manager), tenantSlug: slug, tenantId: tid });
          }
          if (manager && !get().users.some((u) => u.id === manager.id)) {
            set((s) => ({ users: [...s.users, { ...manager, ...(tid ? { tenantId: tid } : {}) }] }));
          }
        },
        resetDemo: () => {
          const slug = get().tenantSlug;
          set(tenantSeedData(slug ? useTenant.getState().getSchool(slug) : null));
        },
        restoreReportDemo: () => {
          const state = get();
          const uid = useAuth.getState().userId;
          const mgr = uid ? usePlatform.getState().managers.find((m) => m.id === uid) : undefined;
          const actor = state.users.find((u) => u.id === uid) ?? (mgr ? managerToUser(mgr) : undefined);
          const school = state.tenantSlug ? useTenant.getState().getSchool(state.tenantSlug) : undefined;
          if (!school || school.id !== state.tenantId || !isDemoTenant(school.slug) || !actor?.active || actor.tenantId !== school.id || (actor.schoolSlug && actor.schoolSlug !== school.slug) || (actor.role !== 'manager' && actor.role !== 'school_manager')) return false;
          const patch = restoreReportSamples(state, tenantSeedData(school), school.slug);
          set(patch);
          return true;
        },
        logAudit: audit,
        savePhase3: (record) => {
          const state=get();
          const actor=state.users.find(u=>u.id===useAuth.getState().userId);
          const tenantId=state.tenantId ?? DEFAULT_TENANT_ID;
          const error=phase3Error(record,state.phase3Records,tenantId,actor,state.students,state.users,state.roleHolders);
          if(error) return fail(error);
          if(record.kind==='message' && record.targetIds.some(id=>!(record.targetType==='class'?state.classes:record.targetType==='division'?state.divisions:state.departments).some(r=>r.id===id))) return fail(t.phase3.invalid);
          const previous=state.phase3Records.find(r=>r.id===record.id);
          if(previous?.updatedAt===record.updatedAt) return ok(previous);
          const next=nextDocumentVersion(previous,{...record,title:record.title.trim(),authorId:previous?.authorId??actor?.id??'',authorName:previous?.authorName??actor?.fullName??'',createdAt:previous?.createdAt??record.createdAt});
          set({phase3Records:[next,...state.phase3Records.filter(r=>r.id!==record.id)]});
          audit(t.phase3[moduleForRecord(next.kind)],t.actions.save,next.kind,next.id,next.title);
          return ok(next);
        },
        markPhase3Read: (id) => {
          const state=get(); const uid=useAuth.getState().userId;
          const actor=state.users.find(u=>u.id===uid);
          const record=state.phase3Records.find(r=>r.id===id);
          if(!uid||!actor||!record||record.kind!=='message'||record.tenant_id!==(state.tenantId??DEFAULT_TENANT_ID)||!messagePublished(record,new Date().toISOString())||!audienceIncludes(record,actor,state.students,state.roleHolders)) return fail(t.toast.noPermission);
          set({phase3Records:state.phase3Records.map(r=>r.id===id?{...r,readBy:[...new Set([...r.readBy,uid])]}:r)});
          return ok(undefined);
        },

        addUser: (u) => {
          if (get().users.some((x) => x.username.trim().toLowerCase() === u.username.trim().toLowerCase())) {
            return fail(t.errors.usernameTaken);
          }
          const tid = get().tenantId;
          const slug = get().tenantSlug;
          const user: User = { password: generateTempPassword(), mustChangePassword: true, ...u, username: u.username.trim().toLowerCase(), ...(tid ? { tenantId: tid } : {}), ...(slug ? { schoolSlug: slug } : {}), id: uuid(), failedLogins: 0, createdAt: todayIso() };
          set((s) => ({ users: [...s.users, user] }));
          audit("ተጠቃሚዎች", "መፍጠር", "ተጠቃሚ", user.id, `${user.fullName} (${t.roles[user.role]}) ተፈጠረ`);
          return ok(user);
        },
        updateUser: (id, rawPatch) => {
          const patch: Partial<User> = { ...rawPatch };
          if (patch.username !== undefined) patch.username = patch.username.trim().toLowerCase();
          if (patch.password !== undefined) patch.password = patch.password.trim();
          set((s) => ({ users: s.users.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
          const u = get().users.find((x) => x.id === id);
          if (u && (patch.password !== undefined || patch.username !== undefined)) usePlatform.getState().syncFromUser(u);
          audit("ተጠቃሚዎች", "ማሻሻል", "ተጠቃሚ", id, `${u?.fullName ?? ""} — ሚና/መረጃ ተሻሻለ`);
        },
        toggleUserActive: (id) => {
          set((s) => ({ users: s.users.map((u) => (u.id === id ? { ...u, active: !u.active } : u)) }));
          const u = get().users.find((x) => x.id === id);
          audit("ተጠቃሚዎች", u?.active ? "ማንቃት" : "ማገድ", "ተጠቃሚ", id, u?.fullName ?? "");
        },
        setUserCredentials: (id, username, password) => {
          const s = get();
          const target = s.users.find((u) => u.id === id);
          if (!target) return fail(t.errors.notFound);
          const err = credentialError(s.users, id, username, password);
          if (err === "username_taken") return fail(t.errors.usernameTaken);
          if (err) return fail(t.errors.usernameInvalid);
          const pw = password.trim();
          const next: User = { ...target, username: username.trim().toLowerCase(), ...(pw ? { password: pw, mustChangePassword: true } : {}), active: target.credentialsPending ? true : target.active, failedLogins: 0 };
          delete next.credentialsPending;
          set((x) => ({ users: x.users.map((u) => (u.id === id ? next : u)) }));
          usePlatform.getState().syncFromUser(next);
          audit("ተጠቃሚዎች", "የመግቢያ መረጃ", "ተጠቃሚ", id, `${next.fullName} — የተጠቃሚ ስምና የይለፍ ቃል ተሰጠ`);
          return ok(undefined);
        },
        resetPassword: (id) => {
          const temp = generateTempPassword();
          set((s) => ({ users: s.users.map((u) => (u.id === id ? { ...u, password: temp, failedLogins: 0, mustChangePassword: true } : u)) }));
          const linked = get().users.find((x) => x.id === id)?.studentId;
          if (linked) set((s) => ({ students: s.students.map((x) => (x.id === linked ? { ...x, password: temp } : x)) }));
          const u = get().users.find((x) => x.id === id);
          if (u) usePlatform.getState().syncFromUser(u);
          audit("ተጠቃሚዎች", "የይለፍ ቃል ማስጀመር", "ተጠቃሚ", id, `${u?.fullName ?? ""} — ጊዜያዊ የይለፍ ቃል ተሰጠ`);
          return temp;
        },
        setStudentActive: (id, active) => {
          set((s) => ({
            students: s.students.map((x) => (x.id === id ? { ...x, status: active ? "active" : "inactive" } : x)),
            users: s.users.map((u) => (u.studentId === id ? { ...u, active } : u)),
          }));
          audit("ተማሪዎች", active ? "ማንቃት" : "ማገድ", "ተማሪ", id, get().students.find((x) => x.id === id)?.fullName ?? "");
        },
        bulkCreateStudentAccounts: (studentIds) => {
          const { users, students } = get();
          const created: User[] = [];
          for (const sid of studentIds) {
            if (users.some((u) => u.studentId === sid)) continue;
            const st = students.find((s) => s.id === sid);
            if (!st) continue;
            created.push({
              id: uuid(),
              username: studentUsername(st, users),
              fullName: st.fullName,
              email: "",
              phone: st.phone,
              role: "student",
              studentId: sid,
              active: true,
              failedLogins: 0,
              createdAt: todayIso(),
            });
          }
          set((s) => ({ users: [...s.users, ...created] }));
          audit("ተጠቃሚዎች", "በጅምላ መፍጠር", "ተጠቃሚ", "bulk", `${created.length} የተማሪ መለያዎች ተፈጠሩ`);
          return ok(created.length);
        },
        addAcademicYear: (y) => {
          const year: AcademicYear = { ...y, id: uuid(), status: "planned" };
          set((s) => ({ academicYears: [...s.academicYears, year] }));
          audit("የትምህርት ዘመን", "መፍጠር", "የትምህርት ዘመን", year.id, year.name);
        },
        activateAcademicYear: (id) => {
          set((s) => ({
            academicYears: s.academicYears.map((y) =>
              y.id === id ? { ...y, status: "active" } : y.status === "active" ? { ...y, status: "closed" } : y,
            ),
          }));
          audit("የትምህርት ዘመን", "ማንቃት", "የትምህርት ዘመን", id, get().academicYears.find((y) => y.id === id)?.name ?? "");
        },
        closeAcademicYear: (id) => {
          const y = get().academicYears.find((x) => x.id === id);
          if (!y) return fail(t.errors.notFound);
          if (y.status === "active") return fail(t.errors.yearActive);
          set((s) => ({ academicYears: s.academicYears.map((x) => (x.id === id ? { ...x, status: "closed" } : x)) }));
          audit("የትምህርት ዘመን", "መዝጋት", "የትምህርት ዘመን", id, y.name);
          return ok(undefined);
        },
        updateAcademicYear: (id, patch) => {
          set((s) => ({ academicYears: s.academicYears.map((y) => (y.id === id ? { ...y, ...patch } : y)) }));
          audit("የትምህርት ዘመን", "ማሻሻል", "የትምህርት ዘመን", id, get().academicYears.find((y) => y.id === id)?.name ?? "");
        },
        updateSettings: (patch) => {
          set((s) => ({ settings: { ...s.settings, ...patch } }));
          audit("ቅንብሮች", "ማሻሻል", "ቅንብር", Object.keys(patch).join(","), "የሥርዓት ቅንብሮች ተሻሻሉ");
        },
        runBackup: () => {
          set((s) => ({ settings: { ...s.settings, backupStatus: "ok", lastBackupAt: nowIso() } }));
          audit("ምትኬ", "ምትኬ መውሰድ", "ሥርዓት", "backup", "በእጅ የተወሰደ ምትኬ ተጠናቋል");
        },

        registerStudent: (input, opts) => {
          const s = get();
          const withAccount = opts?.withAccount ?? true;
          const activeYear = s.academicYears.find((y) => y.status === "active");
          const code = nextStudentCode(s.students);
          const taken = takenUsernames(s.students, s.users);
          const wanted = input.username ? normalizeUsername(input.username) : "";
          if (wanted && !isValidUsername(wanted)) return fail(t.errors.usernameInvalid);
          if (wanted && taken.some((u) => normalizeUsername(u) === wanted)) return fail(t.errors.usernameTaken);
          const tid = s.tenantId;
          const slug = s.tenantSlug;
          const scope = { ...(tid ? { tenantId: tid } : {}), ...(slug ? { schoolSlug: slug } : {}) };
          const password = generateTempPassword();
          if (!withAccount) {
            const { username: _u, password: _p, ...rest } = input;
            const member: Student = {
              ...rest,
              ...classOrganization(s.classes.find(c => c.id === input.classId)),
              id: uuid(),
              code,
              ...scope,
              status: "active",
              joinDate: input.joinDate ?? todayIso(),
              enrollments: activeYear ? [{ academicYearId: activeYear.id, classId: input.classId, ...classOrganization(s.classes.find(c => c.id === input.classId)), status: "enrolled" }] : [],
            };
            set((st) => ({ students: [...st.students, member] }));
            audit("አባላት", "መመዝገብ", "ተማሪ", member.id, `${member.fullName} ያለ መግቢያ መለያ ተመዘገበ`);
            return ok(member);
          }
          const student: Student = {
            ...input,
            ...classOrganization(s.classes.find(c => c.id === input.classId)),
            id: uuid(),
            code,
            username: wanted || uniqueUsername(baseStudentUsername(code), taken),
            password,
            ...scope,
            status: "active",
            joinDate: input.joinDate ?? todayIso(),
            enrollments: activeYear ? [{ academicYearId: activeYear.id, classId: input.classId, ...classOrganization(s.classes.find(c => c.id === input.classId)), status: "enrolled" }] : [],
          };
          const account: User = {
            id: uuid(),
            username: student.username ?? code,
            fullName: student.fullName,
            email: "",
            phone: student.phone,
            role: "student",
            studentId: student.id,
            active: true,
            failedLogins: 0,
            password,
            ...scope,
            createdAt: todayIso(),
          };
          set((st) => ({ students: [...st.students, student], users: [...st.users, account] }));
          audit("ተማሪዎች", "መመዝገብ", "ተማሪ", student.id, `${student.fullName} ተመዘገበ`);
          return ok(student);
        },
        updateStudent: (id, patch) => {
          const username = patch.username ? normalizeUsername(patch.username) : undefined;
          set((s) => ({
            students: s.students.map((x) => (x.id === id ? { ...x, ...patch, ...classOrganization(s.classes.find(c => c.id === (patch.classId ?? x.classId))), ...(username ? { username } : {}) } : x)),
            users: s.users.map((u) =>
              u.studentId === id
                ? { ...u, ...(username ? { username } : {}), ...(patch.status ? { active: patch.status === "active" } : {}) }
                : u,
            ),
          }));
          audit("ተማሪዎች", "ማሻሻል", "ተማሪ", id, get().students.find((x) => x.id === id)?.fullName ?? "");
        },
        createStudentLogin: (studentId, username) => {
          const s = get();
          const st = s.students.find((x) => x.id === studentId);
          if (!st) return fail(t.errors.notFound);
          if (s.users.some((u) => u.studentId === studentId)) return fail(t.errors.usernameTaken);
          const taken = takenUsernames(s.students.filter((x) => x.id !== studentId), s.users);
          const wanted = username ? normalizeUsername(username) : "";
          if (wanted && !isValidUsername(wanted)) return fail(t.errors.usernameInvalid);
          if (wanted && taken.some((u) => normalizeUsername(u) === wanted)) return fail(t.errors.usernameTaken);
          const finalName = wanted || uniqueUsername(baseStudentUsername(st.code), taken);
          const password = generateTempPassword();
          const scope = { ...(s.tenantId ? { tenantId: s.tenantId } : {}), ...(s.tenantSlug ? { schoolSlug: s.tenantSlug } : {}) };
          const account: User = {
            id: uuid(), username: finalName, fullName: st.fullName, email: "", phone: st.phone, role: "student",
            studentId, active: st.status === "active", failedLogins: 0, password, ...scope, createdAt: todayIso(),
          };
          set((x) => ({
            students: x.students.map((m) => (m.id === studentId ? { ...m, username: finalName, password } : m)),
            users: [...x.users, account],
          }));
          audit("አባላት", "መለያ መፍጠር", "ተጠቃሚ", account.id, `${st.fullName} የመግቢያ መለያ ተፈጠረለት`);
          return ok({ username: finalName, password });
        },
        setStudentStatus: (id, status) => {
          set((s) => ({
            students: s.students.map((x) => (x.id === id ? { ...x, status } : x)),
            users: s.users.map((u) => (u.studentId === id ? { ...u, active: status === "active" } : u)),
          }));
          audit("አባላት", "ሁኔታ መቀየር", "ተማሪ", id, t.status[status as keyof typeof t.status] ?? status);
        },
        saveTeacher: (input) => {
          const s = get();
          const tid = s.tenantId ?? DEFAULT_TENANT_ID;
          if (!input.fullName.trim()) return fail(t.validation.required);
          const existing = input.id ? s.teachers.find((x) => x.id === input.id) : undefined;
          const taken = new Set(s.teachers.map((x) => x.code));
          let n = s.teachers.length + 1;
          while (taken.has(`መም-${String(n).padStart(3, "0")}`)) n++;
          const teacher: Teacher = { ...(existing?.userId ? { userId: existing.userId } : {}), ...input, id: existing?.id ?? uuid(), tenant_id: tid, code: existing?.code ?? `መም-${String(n).padStart(3, "0")}` };
          // A newly registered teacher without a login gets a pending account in the chairperson's Users list.
          let pending: User | undefined;
          if (!existing && !teacher.userId) {
            pending = {
              id: uuid(), username: "", fullName: teacher.fullName.trim(), email: "", phone: teacher.phone, role: "teacher", active: false,
              credentialsPending: true, failedLogins: 0, classIds: [...teacher.classIds], tenantId: tid, ...(s.tenantSlug ? { schoolSlug: s.tenantSlug } : {}), createdAt: todayIso(),
            };
            teacher.userId = pending.id;
          }
          set((x) => ({ teachers: existing ? x.teachers.map((m) => (m.id === teacher.id ? teacher : m)) : [...x.teachers, teacher], ...(pending ? { users: [...x.users, pending] } : {}) }));
          audit("ትምህርትና ሥልጠና", existing ? "ማሻሻል" : "መመዝገብ", "መምህር", teacher.id, teacher.fullName);
          return ok(teacher);
        },
        saveSchedule: (input) => {
          const s = get();
          const tid = s.tenantId ?? DEFAULT_TENANT_ID;
          const draft: ScheduleDraft & typeof input = { ...input, tenant_id: tid };
          const conflict = findScheduleConflict(draft, s.lessonSchedules);
          if (conflict) return fail(conflict.error);
          const row: LessonSchedule = { ...input, id: input.id ?? uuid(), tenant_id: tid };
          set((x) => ({ lessonSchedules: input.id ? x.lessonSchedules.map((m) => (m.id === row.id ? row : m)) : [...x.lessonSchedules, row] }));
          audit("ትምህርትና ሥልጠና", "መርሐ ግብር", "ክፍለ ጊዜ", row.id, `${row.subject} ${row.start}–${row.end}`);
          return ok(row);
        },
        removeSchedule: (id) => set((x) => ({ lessonSchedules: x.lessonSchedules.filter((m) => m.id !== id) })),
        recordTeacherAttendance: (input) => {
          const s = get();
          if (!s.teachers.some((x) => x.id === input.teacherId) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return fail(t.validation.required);
          const tid = s.tenantId ?? DEFAULT_TENANT_ID;
          const same = (r: TeacherAttendance) => r.teacherId === input.teacherId && r.date === input.date && (r.scheduleId ?? "") === (input.scheduleId ?? "");
          const prev = s.teacherAttendance.find(same);
          const row: TeacherAttendance = { ...input, id: prev?.id ?? uuid(), tenant_id: tid };
          set((x) => ({ teacherAttendance: prev ? x.teacherAttendance.map((m) => (m.id === row.id ? row : m)) : [...x.teacherAttendance, row] }));
          return ok(undefined);
        },
        saveAssessment: (input) => {
          const s = get();
          const actor = s.users.find((user) => user.id === useAuth.getState().userId);
          if (!validScore(input) || !input.subject.trim()) return fail(t.validation.required);
          if (!actor || !teacherCanEnterScore(actor, s.teachers, s.classes, s.students, s.lessonSchedules, input)) return fail(t.toast.noPermission);
          const tid = s.tenantId ?? DEFAULT_TENANT_ID;
          const prev = s.assessments.find((a) => a.studentId === input.studentId && a.classId === input.classId && a.academicYearId === input.academicYearId && a.subject.trim() === input.subject.trim());
          const row: Assessment = { ...input, subject: input.subject.trim(), id: prev?.id ?? uuid(), tenant_id: tid };
          set((x) => ({ assessments: prev ? x.assessments.map((m) => (m.id === row.id ? row : m)) : [...x.assessments, row] }));
          audit("ትምህርትና ሥልጠና", "ውጤት", "ውጤት", row.id, `${row.subject}: ${row.coursework}+${row.exam}`);
          return ok(row);
        },
        saveRoleHolder: (input) => {
          const s = get();
          if (!input.roleTitle.trim() || !s.students.some((x) => x.id === input.studentId) || input.meetingsAttended < 0 || input.meetingsAttended > input.meetingsHeld) return fail(t.validation.required);
          const tid = s.tenantId ?? DEFAULT_TENANT_ID;
          const row: RoleHolder = { ...input, id: input.id ?? uuid(), tenant_id: tid };
          set((x) => ({ roleHolders: input.id ? x.roleHolders.map((m) => (m.id === row.id ? row : m)) : [...x.roleHolders, row] }));
          audit("አባላት", "ኃላፊነት", "ኃላፊ", row.id, row.roleTitle);
          return ok(row);
        },
        importStudents: (rows) => {
          let count = 0;
          for (const r of rows) {
            const res = get().registerStudent(r);
            if (res.ok) count++;
          }
          audit("ተማሪዎች", "ማስመጣት", "ተማሪ", "bulk", `${count} ተማሪዎች ከፋይል ገቡ`);
          return ok(count);
        },
        promoteStudents: (toYearId, promotions) => {
          set((s) => ({
            students: s.students.map((st) => {
              const p = promotions.find((x) => x.studentId === st.id);
              if (!p) return st;
              const prev = st.enrollments.map((e) =>
                e.classId === st.classId && e.status === "enrolled" ? { ...e, status: p.status } : e,
              );
              if (p.status === "graduated") return { ...st, status: "graduated", enrollments: prev };
              return {
                ...st,
                classId: p.toClassId,
                ...classOrganization(s.classes.find(c => c.id === p.toClassId)),
                enrollments: [...prev, { academicYearId: toYearId, classId: p.toClassId, ...classOrganization(s.classes.find(c => c.id === p.toClassId)), status: "enrolled" }],
              };
            }),
          }));
          audit("ተማሪዎች", "ማሳለፍ", "ተማሪ", "bulk", `${promotions.length} ተማሪዎች ወደ ቀጣዩ ዘመን ተዛወሩ`);
          return ok(promotions.length);
        },
        addClass: (c) => {
          const cls: SchoolClass = { ...c, id: uuid() };
          if (!canSaveClass(get().classes, cls)) return;
          set((s) => ({ classes: [...s.classes, cls] }));
          audit("ክፍሎች", "መፍጠር", "ክፍል", cls.id, cls.name);
        },
        updateClass: (id, patch) => {
          const current = get().classes.find(c => c.id === id);
          if (!current || !canSaveClass(get().classes, { ...current, ...patch })) return;
          set((s) => ({ classes: s.classes.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
          audit("ክፍሎች", "ማሻሻል", "ክፍል", id, get().classes.find((c) => c.id === id)?.name ?? "");
        },

        saveClass: (c) => {
          const actor = get().users.find(u => u.id === useAuth.getState().userId);
          if (!actor || !canManageClasses(actor.role)) return fail(t.toast.noPermission);
          if (!canSaveClass(get().classes, c)) return fail(t.students.invalid);
          const exists = get().classes.some(x => x.id === c.id);
          set((s) => ({ classes: exists ? s.classes.map(x => x.id === c.id ? { ...x, ...c } : x) : [...s.classes, c] }));
          audit("ክፍሎች", exists ? "ማሻሻል" : "መፍጠር", "ክፍል", c.id, c.name);
          return ok(null);
        },

        submitAttendance: (input) => {
          const s = get();
          const actor = s.users.find(u => u.id === useAuth.getState().userId);
          const source = input.source ?? (actor?.role === "membership_head" ? "membership" : "teacher");
          if (!actor || !can(actor.role, "attendance.record") || (source === "membership") !== (actor.role === "membership_head")) return fail(t.toast.noPermission);
          const cls = s.classes.find((c) => c.id === input.classId);
          const yearId = cls?.academicYearId ?? input.academicYearId;
          const year = s.academicYears.find(y => y.id === yearId && y.status === "active");
          const groupValid = !!cls || source === "membership" && (input.classId === "membership:all" || s.divisions.some(d => `division:${d.id}` === input.classId && d.tenant_id === (s.tenantId ?? DEFAULT_TENANT_ID) && d.active && !d.archived));
          if (!groupValid || !year || input.date > todayIso() || input.date < year.startDate || input.date > year.endDate) return fail(t.validation.invalid);
          const slot = attendanceScheduleOptions(s.lessonSchedules, input.classId, year.id, input.date, source).find((lesson) => lesson.id === input.scheduleId);
          const sessionName = slot ? attendanceSessionName(slot, s.classes, source === "membership") : "";
          if (!slot || !slot.id || sessionName !== input.sessionName) return fail(t.validation.invalid);
          if (source === "teacher" && !cls?.teacherIds.includes(actor.id) && !actor.classIds?.includes(input.classId)) return fail(t.toast.noPermission);
          const roster = attendanceRoster(s.students, s.classes, input.classId, year.id, source);
          if (!roster.length || input.records.length !== roster.length || new Set(input.records.map(r => r.studentId)).size !== roster.length || input.records.some(r => !roster.some(st => st.id === r.studentId) || !["present", "absent", "late"].includes(r.status))) return fail(t.validation.invalid);
          const key = { classId: input.classId, academicYearId: year.id, date: input.date, sessionName: input.sessionName, source };
          if (input.clientUuid && s.attendanceSessions.some((x) => x.clientUuid === input.clientUuid)) {
            const existing = s.attendanceSessions.find((x) => x.clientUuid === input.clientUuid);
            if (existing) return ok(existing); // idempotent replay
          }
          if (findSessionConflict(s.attendanceSessions, key)) return fail(t.errors.attendanceConflict);
          const session: AttendanceSession = {
            ...key,
            id: uuid(),
            recordedBy: actor.id,
            recordedByRole: actor.role,
            createdAt: nowIso(),
            scheduleId: slot.id,
            ...(input.clientUuid ? { clientUuid: input.clientUuid } : {}),
            records: input.records.map(r => ({ ...r, source })),
          };
          set((st) => ({ attendanceSessions: [...st.attendanceSessions, session] }));
          audit(t.nav.attendance, t.actions.save, t.nav.attendance, session.id, `${cls?.name ?? t.organization.divisions} — ${input.sessionName}`);
          return ok(session);
        },
        correctAttendance: (sessionId, records, reason) => {
          const state = get();
          const actor = state.users.find(u => u.id === useAuth.getState().userId);
          const session = state.attendanceSessions.find(x => x.id === sessionId);
          if (!actor || !session || !reason.trim() || !can(actor.role, "attendance.record") || (attendanceSource(session) === "membership") !== (actor.role === "membership_head")) return fail(t.toast.noPermission);
          const cls = state.classes.find(c => c.id === session.classId);
          if (attendanceSource(session) === "teacher" && !cls?.teacherIds.includes(actor.id) && !actor.classIds?.includes(session.classId)) return fail(t.toast.noPermission);
          if (records.length !== session.records.length || new Set(records.map(r => r.studentId)).size !== records.length || records.some(r => !session.records.some(old => old.studentId === r.studentId) || !["present", "absent", "late"].includes(r.status))) return fail(t.validation.invalid);
          set((s) => ({
            attendanceSessions: s.attendanceSessions.map((x) => (x.id === sessionId ? { ...x, records: records.map(r => ({ ...r, source: attendanceSource(session) })) } : x)),
          }));
          audit("ክትትል", "ማስተካከል", "ክትትል", sessionId, reason);
          return ok(undefined);
        },

        addTransaction: (input) => {
          if (!(input.amount > 0)) return fail(t.errors.amountInvalid);
          const { clientUuid: _c, ...rest } = input;
          const tx: Transaction = {
            ...rest,
            id: uuid(),
            ref: nextRef(),
            effect: effectForType(input.type),
            status: "Pending",
            createdBy: useAuth.getState().userId ?? "system",
            createdAt: nowIso(),
          };
          set((s) => ({ transactions: [tx, ...s.transactions] }));
          audit("ፋይናንስ", "መመዝገብ", "ግብይት", tx.id, `${tx.ref} — ${tx.description}`);
          const { settings } = get();
          if (tx.type === "Expense" && tx.amount > settings.expenseThreshold) {
            get().pushNotification({
              role: "manager",
              title: "ከገደብ በላይ ወጪ ተመዝግቧል",
              body: `${tx.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })} ብር — ${tx.description}`,
              kind: "warning",
              link: "/finance",
            });
          }
          return ok(tx);
        },
        verifyTransaction: (id) => {
          const tx = get().transactions.find((x) => x.id === id);
          if (!tx) return fail(t.errors.notFound);
          if (tx.status !== "Pending") return fail(t.errors.notPending);
          const by = useAuth.getState().userId ?? "system";
          set((s) => ({
            transactions: s.transactions.map((x) =>
              x.id === id ? { ...x, status: "Verified", verifiedBy: by, verifiedAt: nowIso() } : x,
            ),
            accounts: s.accounts.map((a) => (a.id === tx.accountId ? { ...a, storedBalance: a.storedBalance + tx.effect * tx.amount } : a)),
          }));
          audit("ፋይናንስ", "ማረጋገጥ", "ግብይት", id, `${tx.ref} ተረጋገጠ`);
          return ok(undefined);
        },
        rejectTransaction: (id, reason) => {
          const tx = get().transactions.find((x) => x.id === id);
          if (!tx) return fail(t.errors.notFound);
          if (tx.status !== "Pending") return fail(t.errors.notPending);
          if (!reason.trim()) return fail(t.errors.reasonRequired);
          set((s) => ({
            transactions: s.transactions.map((x) => (x.id === id ? { ...x, status: "Rejected", rejectReason: reason } : x)),
          }));
          audit("ፋይናንስ", "ውድቅ ማድረግ", "ግብይት", id, `${tx.ref} — ${reason}`);
          return ok(undefined);
        },
        reverseTransaction: (id, reason) => {
          const original = get().transactions.find((x) => x.id === id);
          if (!original) return fail(t.errors.notFound);
          const err = validateCorrection(original, "Reversal", reason);
          if (err) return fail(correctionMessage[err]);
          const by = useAuth.getState().userId ?? "system";
          const rev = buildReversal(original, reason, { id: uuid(), ref: nextRef(), createdBy: by, createdAt: nowIso(), date: todayIso() });
          set((s) => ({
            transactions: [rev, ...s.transactions.map((x) => (x.id === id ? { ...x, status: "Reversed" as const } : x))],
            accounts: s.accounts.map((a) => (a.id === rev.accountId ? { ...a, storedBalance: a.storedBalance + rev.effect * rev.amount } : a)),
          }));
          audit("ፋይናንስ", "መቀልበስ", "ግብይት", id, `${original.ref} ተቀለበሰ — ${reason}`);
          return ok(rev);
        },
        adjustTransaction: (id, input) => {
          const original = get().transactions.find((x) => x.id === id);
          if (!original) return fail(t.errors.notFound);
          const err = validateCorrection(original, "Adjustment", input.reason, input.amount);
          if (err) return fail(correctionMessage[err]);
          const by = useAuth.getState().userId ?? "system";
          const adj: Transaction = {
            id: uuid(),
            ref: nextRef(),
            type: "Adjustment",
            effect: input.effect,
            accountId: original.accountId,
            ...(original.categoryId ? { categoryId: original.categoryId } : {}),
            amount: input.amount,
            date: todayIso(),
            description: original.description,
            paymentMethod: original.paymentMethod,
            status: "Verified",
            originalTransactionId: original.id,
            reason: input.reason,
            createdBy: by,
            createdAt: nowIso(),
            verifiedBy: by,
            verifiedAt: nowIso(),
          };
          set((s) => ({
            transactions: [adj, ...s.transactions],
            accounts: s.accounts.map((a) => (a.id === adj.accountId ? { ...a, storedBalance: a.storedBalance + adj.effect * adj.amount } : a)),
          }));
          audit("ፋይናንስ", "ማስተካከል", "ግብይት", id, `${original.ref} ተስተካከለ — ${input.reason}`);
          return ok(adj);
        },
        transferFunds: ({ fromId, toId, amount, date, description }) => {
          if (fromId === toId) return fail(t.errors.sameAccount);
          if (!(amount > 0)) return fail(t.errors.amountInvalid);
          const by = useAuth.getState().userId ?? "system";
          const group = uuid();
          const base = { amount, date, description, paymentMethod: "bank_transfer" as const, status: "Verified" as const, transferGroupId: group, createdBy: by, createdAt: nowIso(), verifiedBy: by, verifiedAt: nowIso() };
          const out: Transaction = { ...base, id: uuid(), ref: nextRef(), type: "TransferOut", effect: -1, accountId: fromId };
          const inn: Transaction = { ...base, id: uuid(), ref: `ግብ-${String(get().transactions.length + 2).padStart(4, "0")}`, type: "TransferIn", effect: 1, accountId: toId };
          // Both legs are saved together (single DB transaction on the server).
          set((s) => ({
            transactions: [inn, out, ...s.transactions],
            accounts: s.accounts.map((a) =>
              a.id === fromId ? { ...a, storedBalance: a.storedBalance - amount } : a.id === toId ? { ...a, storedBalance: a.storedBalance + amount } : a,
            ),
          }));
          audit("ፋይናንስ", "ማስተላለፍ", "ግብይት", group, `${amount} ብር ተላለፈ`);
          return ok(undefined);
        },
        addAccount: (a) => {
          const acc: Account = { ...a, id: uuid(), storedBalance: a.openingBalance };
          set((s) => ({ accounts: [...s.accounts, acc] }));
          audit("ፋይናንስ", "ሂሳብ መክፈት", "ሂሳብ", acc.id, acc.name);
        },
        addFinanceCategory: (c) => {
          set((s) => ({ financeCategories: [...s.financeCategories, { ...c, id: uuid() }] }));
          audit("ፋይናንስ", "ምድብ መፍጠር", "ምድብ", "-", c.name);
        },
        recordContribution: ({ studentId, period, amount, accountId }) => {
          if (get().contributions.some((c) => c.studentId === studentId && c.period === period)) {
            return fail(t.errors.duplicateContribution);
          }
          const st = get().students.find((s) => s.id === studentId);
          const res = get().addTransaction({
            type: "Income",
            accountId,
            categoryId: "fc-contrib",
            amount,
            date: todayIso(),
            description: `ወርሃዊ መዋጮ — ${st?.fullName ?? ""} (${period})`,
            paymentMethod: "cash",
            contributorId: studentId,
          });
          if (!res.ok) return res;
          const c: Contribution = { id: uuid(), studentId, period, amount, paidDate: todayIso(), transactionId: res.value.id };
          set((s) => ({ contributions: [...s.contributions, c] }));
          return ok(undefined);
        },
        acknowledgeExpense: (id) => {
          set((s) => ({ settings: { ...s.settings, acknowledgedExpenseIds: [...s.settings.acknowledgedExpenseIds, id] } }));
          audit("ፋይናንስ", "ግምገማ", "ግብይት", id, "ከገደብ በላይ ወጪ ታይቷል");
        },

        addAsset: (a) => {
          const asset: Asset = { ...a, id: uuid(), code: `ንብ-${String(get().assets.length + 1).padStart(3, "0")}` };
          set((s) => ({ assets: [...s.assets, asset] }));
          audit("ንብረት", "መመዝገብ", "ንብረት", asset.id, asset.name);
        },
        updateAsset: (id, patch) => {
          set((s) => ({ assets: s.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
          audit("ንብረት", "ማሻሻል", "ንብረት", id, get().assets.find((a) => a.id === id)?.name ?? "");
        },
        addAssetCategory: (c) => {
          set((s) => ({ assetCategories: [...s.assetCategories, { ...c, id: uuid() }] }));
        },
        issueAsset: (input) => {
          const asset = get().assets.find((a) => a.id === input.assetId);
          if (!asset) return fail(t.errors.notFound);
          if (!(input.quantity > 0)) return fail(t.errors.amountInvalid);
          if (input.quantity > availableQuantity(asset, get().assetIssues)) return fail(t.errors.insufficientStock);
          const issue: AssetIssue = { ...input, id: uuid(), returnedQuantity: 0, damagedOnReturn: 0, missingOnReturn: 0, status: "issued" };
          set((s) => ({ assetIssues: [issue, ...s.assetIssues] }));
          audit("ንብረት", "መስጠት", "ንብረት", asset.id, `${input.quantity} ${asset.name} ለ${input.recipientName} ተሰጠ`);
          return ok(issue);
        },
        returnAsset: (issueId, input) => {
          const issue = get().assetIssues.find((i) => i.id === issueId);
          if (!issue) return fail(t.errors.notFound);
          const asset = get().assets.find((a) => a.id === issue.assetId);
          if (!asset) return fail(t.errors.notFound);
          const err = validateReturn(issue, input);
          if (err === "exceeds_outstanding") return fail(t.errors.exceedsOutstanding);
          if (err === "empty") return fail(t.errors.emptyReturn);
          if (err === "negative") return fail(t.errors.negative);
          const next = applyReturn(asset, issue, input, todayIso());
          set((s) => ({
            assets: s.assets.map((a) => (a.id === asset.id ? next.asset : a)),
            assetIssues: s.assetIssues.map((i) => (i.id === issueId ? next.issue : i)),
          }));
          audit("ንብረት", "መመለስ", "ንብረት", asset.id, `${asset.name}፦ ${input.returned} ተመለሰ፣ ${input.damaged} ተበላሸ፣ ${input.missing} ጠፋ`);
          return ok(undefined);
        },
        recordDamage: (assetId, quantity, note) => {
          const asset = get().assets.find((a) => a.id === assetId);
          if (!asset) return fail(t.errors.notFound);
          if (!(quantity > 0)) return fail(t.errors.amountInvalid);
          if (quantity > availableQuantity(asset, get().assetIssues)) return fail(t.errors.insufficientStock);
          set((s) => ({ assets: s.assets.map((a) => (a.id === assetId ? { ...a, damagedQuantity: a.damagedQuantity + quantity } : a)) }));
          audit("ንብረት", "ብልሽት መመዝገብ", "ንብረት", assetId, `${quantity} ${asset.name} ተበላሸ — ${note}`);
          return ok(undefined);
        },
        recordMissing: (assetId, quantity, note) => {
          const asset = get().assets.find((a) => a.id === assetId);
          if (!asset) return fail(t.errors.notFound);
          if (!(quantity > 0)) return fail(t.errors.amountInvalid);
          if (quantity > availableQuantity(asset, get().assetIssues)) return fail(t.errors.insufficientStock);
          set((s) => ({ assets: s.assets.map((a) => (a.id === assetId ? { ...a, totalQuantity: a.totalQuantity - quantity } : a)) }));
          audit("ንብረት", "መጥፋት መመዝገብ", "ንብረት", assetId, `${quantity} ${asset.name} ጠፋ — ${note}`);
          return ok(undefined);
        },
        addMaintenance: (m) => {
          const asset = get().assets.find((a) => a.id === m.assetId);
          if (!asset) return fail(t.errors.notFound);
          if (m.quantity > asset.damagedQuantity) return fail(t.errors.insufficientStock);
          set((s) => ({ assetMaintenance: [{ ...m, id: uuid(), status: "in_progress" }, ...s.assetMaintenance] }));
          audit("ንብረት", "ጥገና መመዝገብ", "ንብረት", m.assetId, `${asset.name} — ${m.description}`);
          return ok(undefined);
        },
        completeMaintenance: (id) => {
          const m = get().assetMaintenance.find((x) => x.id === id);
          if (!m || m.status === "completed") return;
          set((s) => ({
            assetMaintenance: s.assetMaintenance.map((x) => (x.id === id ? { ...x, status: "completed" } : x)),
            assets: s.assets.map((a) => (a.id === m.assetId ? { ...a, damagedQuantity: Math.max(0, a.damagedQuantity - m.quantity) } : a)),
          }));
          audit("ንብረት", "ጥገና ማጠናቀቅ", "ንብረት", m.assetId, m.description);
        },
        allocateToEvent: (eventId, assetId, quantity) => {
          const s = get();
          const asset = s.assets.find((a) => a.id === assetId);
          if (!asset) return fail(t.errors.notFound);
          if (!(quantity > 0)) return fail(t.errors.amountInvalid);
          if (quantity > allocatableForEvent(asset, s.assetIssues, s.eventAllocations, s.events, eventId)) {
            return fail(t.errors.insufficientStock);
          }
          set((st) => ({ eventAllocations: [...st.eventAllocations, { id: uuid(), eventId, assetId, quantity }] }));
          audit("ንብረት", "ለዝግጅት መመደብ", "ንብረት", assetId, `${quantity} ${asset.name}`);
          return ok(undefined);
        },
        removeAllocation: (id) => set((s) => ({ eventAllocations: s.eventAllocations.filter((a) => a.id !== id) })),

        applyOrganizationChange: (change) => {
          const state = get();
          const actor = state.users.find(u => u.id === useAuth.getState().userId);
          if (!can(actor?.role, change.entity === "department" ? "departments.manage" : "divisions.manage")) return fail(t.toast.noPermission);
          const error = organizationError(state, change, state.tenantId ?? DEFAULT_TENANT_ID);
          if (error) return fail(error);
          if (change.entity === "department") {
            const record = change.record;
            const head = state.users.find(u => u.id === record.headUserId);
            const next = { ...record, name: record.name.trim(), leaderName: head?.fullName ?? record.leaderName };
            set({ departments: [...state.departments.filter(d => d.id !== record.id), next] });
            if (head) set(s => ({ users: s.users.map(u => u.id === head.id ? { ...u, departmentId: record.id } : u) }));
          } else if (change.entity === "division") {
            set({ divisions: [...state.divisions.filter(d => d.id !== change.record.id), { ...change.record, name: change.record.name.trim() }] });
          } else {
            set({ levels: [...state.levels.filter(l => l.id !== change.record.id), { ...change.record, name: change.record.name.trim() }] });
          }
          audit(t.organization.organization, t.actions.save, change.entity, change.record.id, change.record.name);
          return ok(undefined);
        },
        addDepartment: (d) => {
          set((s) => ({ departments: [...s.departments, { ...d, id: uuid() }] }));
          audit("መምሪያዎች", "መፍጠር", "መምሪያ", "-", d.name);
        },
        addDepartmentMember: (m) => {
          set((s) => ({ departmentMembers: [...s.departmentMembers, { ...m, id: uuid() }] }));
          audit("መምሪያዎች", "አባል መጨመር", "መምሪያ", m.departmentId, m.name);
        },
        removeDepartmentMember: (id) => {
          const m = get().departmentMembers.find((x) => x.id === id);
          set((s) => ({ departmentMembers: s.departmentMembers.filter((x) => x.id !== id) }));
          audit("መምሪያዎች", "አባል ማስወገድ", "መምሪያ", m?.departmentId ?? "", m?.name ?? "");
        },
        addProject: (p) => {
          set((s) => ({ devProjects: [{ ...p, id: uuid(), spent: 0, progress: 0 }, ...s.devProjects] }));
          audit("ልማት", "መፍጠር", "ፕሮጀክት", "-", p.title);
        },
        updateProjectProgress: (projectId, progress, note) => {
          const actor = currentActor(get().users);
          const clamped = Math.max(0, Math.min(100, Math.round(progress)));
          set((s) => ({
            devProjects: s.devProjects.map((p) =>
              p.id === projectId ? { ...p, progress: clamped, status: clamped === 100 ? "completed" : p.status === "planned" ? "active" : p.status } : p,
            ),
            progressReports: [{ id: uuid(), projectId, date: todayIso(), progress: clamped, note, author: actor.name }, ...s.progressReports],
          }));
          audit("ልማት", "ሂደት ማሻሻል", "ፕሮጀክት", projectId, `ሂደት ${clamped}% ደረሰ`);
        },
        updateProject: (id, patch) => set((s) => ({ devProjects: s.devProjects.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
        addMezmur: (m) => {
          const mz: Mezmur = { ...m, id: uuid(), createdAt: todayIso() };
          set((s) => ({ mezmurs: [mz, ...s.mezmurs] }));
          audit("መዝሙር", "መፍጠር", "መዝሙር", mz.id, mz.title);
          return mz;
        },
        updateMezmur: (id, patch) => {
          set((s) => ({ mezmurs: s.mezmurs.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
          audit("መዝሙር", "ማሻሻል", "መዝሙር", id, get().mezmurs.find((m) => m.id === id)?.title ?? "");
        },
        addPractice: (p) => set((s) => ({ practiceSchedules: [...s.practiceSchedules, { ...p, id: uuid() }] })),
        addArtsProgram: (p) => set((s) => ({ artsPrograms: [...s.artsPrograms, { ...p, id: uuid() }] })),
        updateArtsProgram: (id, patch) => set((s) => ({ artsPrograms: s.artsPrograms.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

        addEvent: (e) => {
          set((s) => ({ events: [...s.events, { ...e, id: uuid() }] }));
          audit("ዝግጅቶች", "መፍጠር", "ዝግጅት", "-", e.title);
        },
        updateEvent: (id, patch) => set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),
        addTask: (tk) => {
          set((s) => ({ tasks: [{ ...tk, id: uuid(), createdAt: todayIso() }, ...s.tasks] }));
          audit("ተግባራት", "መፍጠር", "ተግባር", "-", tk.title);
        },
        updateTaskStatus: (id, status) => {
          set((s) => ({ tasks: s.tasks.map((x) => (x.id === id ? { ...x, status } : x)) }));
          audit("ተግባራት", "ሁኔታ መቀየር", "ተግባር", id, t.status[status]);
        },
        addAnnouncement: (a) => {
          const actor = currentActor(get().users);
          const an: Announcement = { ...a, id: uuid(), createdAt: nowIso(), readBy: [actor.id], authorId: actor.id, authorName: actor.name };
          set((s) => ({ announcements: [an, ...s.announcements] }));
          audit("ማስታወቂያዎች", "መለጠፍ", "ማስታወቂያ", an.id, an.title);
        },
        markAnnouncementRead: (id) => {
          const uid = useAuth.getState().userId;
          if (!uid) return;
          set((s) => ({
            announcements: s.announcements.map((a) => (a.id === id && !a.readBy.includes(uid) ? { ...a, readBy: [...a.readBy, uid] } : a)),
          }));
        },
        markNotificationRead: (id) => set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
        markAllNotificationsRead: (ids) => set((s) => ({ notifications: s.notifications.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)) })),
        pushNotification: (n) => set((s) => ({ notifications: [{ ...n, id: uuid(), createdAt: nowIso(), read: false }, ...s.notifications] })),
      };
    },
    {
      name: "ssms-db-v1",
      version: 10,
      // v5 adds organizational records and links without reseeding accounts or historical values.
      migrate: (persisted, version) => migrateDbData(persisted, version, activeDbSlug),
      // Each school persists under its own key (see tenantDbKey) — the key follows activateTenant.
      storage: createJSONStorage(() => ({
        getItem: () => localStorage.getItem(activeDbKey),
        setItem: (_name: string, value: string) => localStorage.setItem(activeDbKey, value),
        removeItem: () => localStorage.removeItem(activeDbKey),
      })),
      partialize: (s) => {
        const out: Partial<DbData> = {};
        for (const k of Object.keys(seedData()) as Array<keyof DbData>) {
          (out as Record<string, unknown>)[k] = s[k];
        }
        return out as DbData;
      },
    },
  ),
);

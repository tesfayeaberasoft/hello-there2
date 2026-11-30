import type { SchoolClass } from "@/types/models";
import type { Phase3Mutation } from "@/types/phase3";
/**
 * SSMS `/api/v1` REST client.
 *
 * When `VITE_API_BASE_URL` is set, requests go to the real (PHP) server as JSON with a bearer token.
 * Otherwise a local mock adapter answers the same endpoints from the on-device store, so the whole
 * app runs today with sample data and swapping in the server only touches this file.
 */
import { useAuth } from "@/stores/auth";
import { useDb } from "@/stores/db";
import { usePlatform } from "@/stores/platform";
import { useTenant } from "@/stores/tenant";
import { apiRequest, usingMockApi as clientUsingMockApi } from "@/services/apiClient";
import { managerToUser } from "@/lib/rules/schools";
import { checkTenantLogin, findAssignedManager } from "@/lib/rules/login";
import { DEMO_PASSWORD } from "@/data/mock";
import { t } from "@/i18n";
import { uuid } from "@/lib/format";
import type { Assessment, AttendanceRecord, AttendanceSource, OrganizationChange, AssetIssue, LessonSchedule, TaskStatus, User } from "@/types/models";
import type { ReturnInput } from "@/lib/rules/assets";

export type ApiResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; status: number; conflict?: boolean };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export const API_PREFIX = "/api/v1";
const MAX_FAILED_LOGINS = 5;

export function usingMockApi(): boolean {
  return clientUsingMockApi();
}

async function httpRequest<T>(method: Method, path: string, body?: unknown, idempotencyKey?: string): Promise<ApiResult<T>> {
  return apiRequest<T>(`${API_PREFIX}${path}`, {
    method,
    ...(body !== undefined ? { body } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(path === "/auth/login" ? { raw: true } : {}),
  });
}

/* ---------------- Mock adapter ---------------- */

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const okR = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const errR = (error: string, status = 422, conflict = false): ApiResult<never> => ({ ok: false, error, status, conflict });

type Handler = (params: Record<string, string>, body: unknown) => ApiResult<unknown>;
interface MockRoute {
  method: Method;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}
const routes: MockRoute[] = [];
function route(method: Method, path: string, handler: Handler) {
  const keys: string[] = [];
  const pattern = new RegExp(
    "^" +
      path.replace(/:([a-zA-Z]+)/g, (_, k: string) => {
        keys.push(k);
        return "([^/]+)";
      }) +
      "$",
  );
  routes.push({ method, pattern, keys, handler });
}

export interface LoginBody {
  username: string;
  password: string;
  schoolSlug?: string;
}
export interface LoginResponse {
  token: string;
  user: User;
}

route("POST", "/auth/login", (_, body) => {
  const { username, password, schoolSlug } = body as LoginBody;
  const key = username.trim().toLowerCase();
  if (schoolSlug) {
    const school = useTenant.getState().getSchool(schoolSlug);
    if (!school) return errR(t.tenant.schoolNotFound, 404);
    if (school.status === "suspended") return errR(t.tenant.suspendedBody, 403);
    const managers = usePlatform.getState().managers;
    const matchedMgr = findAssignedManager(managers, school, username);
    if (matchedMgr) {
      if (password.trim() !== (matchedMgr.password ?? "").trim()) return errR(t.login.invalid, 401);
      return okR<LoginResponse>({ token: `mgr.${uuid()}`, user: { ...managerToUser(matchedMgr), schoolSlug: school.slug } });
    }
    const assignedMgr = managers.find((m) => m.schoolId === school.id);
    // Ensure we validate only against this tenant's own user list, never Baja's or another school's.
    if (useDb.getState().tenantSlug !== school.slug) {
      useDb.getState().activateTenant(school, assignedMgr ? managerToUser(assignedMgr) : undefined);
    }
  }
  const db = useDb.getState();
  const school = schoolSlug ? useTenant.getState().getSchool(schoolSlug) : undefined;
  // Platform-assigned managers are verified only by their canonical account above, so a stale school-side copy can't sign in.
  const platformIds = school ? new Set(usePlatform.getState().managers.filter((m) => m.schoolId === school.id).map((m) => m.id)) : new Set<string>();
  const res = checkTenantLogin({
    users: db.users.filter((u) => !platformIds.has(u.id)),
    students: db.students,
    username,
    password,
    tenant: school ? { id: school.id, slug: school.slug } : null,
    fallbackPassword: DEMO_PASSWORD,
    maxFailed: MAX_FAILED_LOGINS,
    newId: uuid,
    today: new Date().toISOString().slice(0, 10),
  });
  if (!res.ok) {
    if (res.reason === "invalid") {
      const u = db.users.find((x) => x.username.trim().toLowerCase() === key);
      if (u) db.updateUser(u.id, { failedLogins: u.failedLogins + 1 });
    }
    return errR(res.reason === "inactive" ? t.login.inactive : res.reason === "locked" ? t.login.locked : t.login.invalid, res.reason === "invalid" ? 401 : res.reason === "locked" ? 423 : 403);
  }
  if (res.createdFromStudent) useDb.setState((st) => ({ users: [...st.users, res.user] }));
  const patch = { failedLogins: 0, lastLogin: new Date().toISOString().slice(0, 19) };
  useDb.getState().updateUser(res.user.id, patch);
  return okR<LoginResponse>({ token: `demo.${uuid()}`, user: { ...res.user, ...patch } });
});

route("POST", "/phase3/records", (_,body) => {
  const record=(body as Phase3Mutation).record;
  const result=useDb.getState().savePhase3(record);
  return result.ok?okR(result.value):errR(result.error,422);
});
route("POST", "/phase3/records/:id/read", (params) => {
  const result=useDb.getState().markPhase3Read(params["id"]??"");
  return result.ok?okR(null):errR(result.error,403);
});
route("POST", "/auth/logout", () => okR(null));

route("POST", "/attendance/sessions", (_, body) => {
  const b = body as AttendanceInput;
  const r = useDb.getState().submitAttendance(b);
  if (!r.ok) return errR(r.error, r.error === t.errors.attendanceConflict ? 409 : 422, r.error === t.errors.attendanceConflict);
  return okR(r.value, 201);
});

route("POST", "/classes", (_, body) => {
  const r = useDb.getState().saveClass(body as SchoolClass);
  return r.ok ? okR(null) : errR(r.error, 403);
});
route("POST", "/education/assessments", (_, body) => {
  const r = useDb.getState().saveAssessment(body as Omit<Assessment, "id" | "tenant_id">);
  return r.ok ? okR(r.value, 201) : errR(r.error, 403);
});
route("POST", "/education/schedules", (_, body) => {
  const r = useDb.getState().saveSchedule(body as Omit<LessonSchedule, "id" | "tenant_id"> & { id?: string });
  return r.ok ? okR(r.value, 201) : errR(r.error, 422);
});
route("DELETE", "/education/schedules/:id", (params) => {
  const id = params["id"] ?? "";
  if (!useDb.getState().lessonSchedules.some((lesson) => lesson.id === id)) return errR(t.errors.notFound, 404);
  useDb.getState().removeSchedule(id);
  return okR(null);
});

route("POST", "/organization/records", (_, body) => {
  const r = useDb.getState().applyOrganizationChange(body as OrganizationChange);
  return r.ok ? okR(null) : errR(r.error);
});
route("PATCH", "/attendance/sessions/:id", (params, body) => {
  const b = body as AttendanceCorrectionInput;
  const r = useDb.getState().correctAttendance(params["id"] ?? "", b.records, b.reason);
  return r.ok ? okR(null) : errR(r.error);
});

route("PATCH", "/tasks/:id/status", (p, body) => {
  const db = useDb.getState();
  if (!db.tasks.some((x) => x.id === p["id"])) return errR(t.errors.notFound, 404);
  db.updateTaskStatus(p["id"] ?? "", (body as { status: TaskStatus }).status);
  return okR(null);
});

route("POST", "/assets/issues", (_, body) => {
  const r = useDb.getState().issueAsset(body as AssetIssueInput);
  return r.ok ? okR(r.value, 201) : errR(r.error, 409, true);
});

route("POST", "/assets/issues/:id/return", (p, body) => {
  const r = useDb.getState().returnAsset(p["id"] ?? "", body as ReturnInput);
  return r.ok ? okR(null) : errR(r.error, 422);
});

route("POST", "/finance/payments", (_, body) => {
  const b = body as FinancePaymentInput;
  if (!b.amount || b.amount <= 0) return errR(t.validation.positive, 422);
  return okR({ ...b, confirmed: true }, 201);
});

async function mockRequest<T>(method: Method, path: string, body?: unknown): Promise<ApiResult<T>> {
  await delay(180 + Math.random() * 220);
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.pattern.exec(path);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1] ?? "")));
    return r.handler(params, body) as ApiResult<T>;
  }
  return errR(t.errors.notFound, 404);
}

export function request<T>(method: Method, path: string, body?: unknown, idempotencyKey?: string): Promise<ApiResult<T>> {
  return !usingMockApi() ? httpRequest<T>(method, path, body, idempotencyKey) : mockRequest<T>(method, path, body);
}

/* ---------------- Typed endpoints ---------------- */

export interface FinancePaymentInput {
  amount: number;
  description: string;
  date: string;
  accountId?: string;
  clientUuid?: string;
}

export interface AttendanceInput {
  classId: string;
  source?: AttendanceSource;
  academicYearId?: string;
  date: string;
  sessionName: string;
  scheduleId?: string;
  records: AttendanceRecord[];
  clientUuid?: string;
}
export interface AttendanceCorrectionInput { id: string; records: AttendanceRecord[]; reason: string; }
export type AssetIssueInput = Omit<AssetIssue, "id" | "returnedQuantity" | "damagedOnReturn" | "missingOnReturn" | "status">;

export const api = {
  classes: { save: (data: SchoolClass, key: string) => request("POST", "/classes", data, key) },
  assessments: { save: (data: Omit<Assessment, "id" | "tenant_id">, key: string) => request("POST", "/education/assessments", data, key) },
  schedules: {
    save: (data: Omit<LessonSchedule, "id" | "tenant_id"> & { id?: string }, key: string) => request("POST", "/education/schedules", data, key),
    remove: (id: string, key: string) => request("DELETE", `/education/schedules/${encodeURIComponent(id)}`, undefined, key),
  },
  organization: { save: (data: OrganizationChange, key: string) => request("POST", "/organization/records", data, key) },
  phase3: { save: (data:Phase3Mutation,key:string)=>request("POST","/phase3/records",data,key), read:(id:string,key:string)=>request("POST",`/phase3/records/${encodeURIComponent(id)}/read`,{},key) },
  auth: {
    login: (body: LoginBody) => request<LoginResponse>("POST", "/auth/login", body),
    logout: () => request<null>("POST", "/auth/logout"),
  },
  attendance: {
    submit: (body: AttendanceInput) => request("POST", "/attendance/sessions", body, body.clientUuid),
    correct: (data: AttendanceCorrectionInput, key: string) => request("PATCH", `/attendance/sessions/${encodeURIComponent(data.id)}`, data, key),
  },
  tasks: {
    updateStatus: (id: string, status: TaskStatus, clientUuid?: string) =>
      request<null>("PATCH", `/tasks/${encodeURIComponent(id)}/status`, { status }, clientUuid),
  },
  assets: {
    issue: (body: AssetIssueInput, clientUuid?: string) => request("POST", "/assets/issues", body, clientUuid),
    return: (issueId: string, body: ReturnInput, clientUuid?: string) =>
      request<null>("POST", `/assets/issues/${encodeURIComponent(issueId)}/return`, body, clientUuid),
  },
  finance: {
    recordPayment: (body: FinancePaymentInput, clientUuid?: string) =>
      request("POST", "/finance/payments", { ...body, ...(clientUuid ? { clientUuid } : {}) }, clientUuid),
  },
};

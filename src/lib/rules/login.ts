/** Tenant credential check (FR-101). Pure so the PHP backend can mirror it. */
import type { Student, User } from "@/types/models";

export interface LoginTenant {
  id: string;
  slug: string;
}

export type LoginCheck =
  | { ok: true; user: User; createdFromStudent: boolean }
  | { ok: false; reason: "invalid" | "inactive" | "locked" };

export const normalizeLoginName = (v: string) => v.trim().toLowerCase();

/** A record belongs to the tenant when either its id or its slug matches (or it is unscoped). */
export function inTenant(rec: { tenantId?: string | undefined; schoolSlug?: string | undefined }, tenant: LoginTenant | null): boolean {
  if (!tenant) return true;
  if (!rec.tenantId && !rec.schoolSlug) return true;
  return rec.tenantId === tenant.id || rec.schoolSlug === tenant.slug;
}

/**
 * Looks up staff/manager users first, then registered students (by their login username).
 * Stored passwords compare exactly; seeded accounts without one accept `fallbackPassword`.
 */
export function checkTenantLogin(args: {
  users: User[];
  students: Student[];
  username: string;
  password: string;
  tenant: LoginTenant | null;
  fallbackPassword: string;
  maxFailed: number;
  newId: () => string;
  today: string;
}): LoginCheck {
  const key = normalizeLoginName(args.username);
  if (!key) return { ok: false, reason: "invalid" };
  const user = args.users.find(
    (u) => inTenant(u, args.tenant) && (normalizeLoginName(u.username) === key || (!!u.email && normalizeLoginName(u.email) === key)),
  );
  const student = args.students.find(
    (st) => inTenant(st, args.tenant) && (!!st.username && normalizeLoginName(st.username) === key || (user?.studentId === st.id)),
  );
  if (user) {
    const expected = user.password ?? student?.password ?? args.fallbackPassword;
    if (user.failedLogins >= args.maxFailed) return { ok: false, reason: "locked" };
    if (args.password !== expected) return { ok: false, reason: "invalid" };
    const linked = user.studentId ? args.students.find((st) => st.id === user.studentId) : undefined;
    if (!user.active || (linked && linked.status !== "active")) return { ok: false, reason: "inactive" };
    return { ok: true, user, createdFromStudent: false };
  }
  if (!student) return { ok: false, reason: "invalid" };
  if (args.password !== (student.password ?? args.fallbackPassword)) return { ok: false, reason: "invalid" };
  if (student.status !== "active") return { ok: false, reason: "inactive" };
  const created: User = {
    id: args.newId(),
    username: normalizeLoginName(student.username ?? key),
    fullName: student.fullName,
    email: "",
    phone: student.phone,
    role: "student",
    studentId: student.id,
    active: true,
    failedLogins: 0,
    ...(student.password ? { password: student.password } : {}),
    ...(args.tenant ? { tenantId: args.tenant.id, schoolSlug: args.tenant.slug } : {}),
    createdAt: args.today,
  };
  return { ok: true, user: created, createdFromStudent: true };
}

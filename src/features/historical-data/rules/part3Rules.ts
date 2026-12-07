import type { AuditLog, Role } from "@/types/models";
import { academicYearOf } from "./historicalRules";
import type { HistoricalContext, HistoricalDataset } from "../types/historicalData";
import type { HistoryWriteContext } from "../types/part2";
import type { AuditEntity, AuditEntry, CloseCheck, PeriodAction, PeriodKind, PeriodRecord, PeriodStatus } from "../types/part3";

const own = (r: { tenantId: string; schoolSlug: string }, ctx: HistoricalContext) => !!ctx.tenantId && !!ctx.schoolSlug && r.tenantId === ctx.tenantId && r.schoolSlug === ctx.schoolSlug;
const APPROVERS: Role[] = ["manager", "school_manager"];
const INITIATORS: Record<PeriodKind, Role[]> = { academic: ["manager", "school_manager", "secretary"], financial: ["manager", "school_manager", "finance", "finance_head"] };
export const MIN_REOPEN_REASON = 10;

export const periodId = (tenantId: string, slug: string, kind: PeriodKind, year: number) => `${tenantId}:${slug}:period:${kind}:${year}`;
export const canSeePeriod = (kind: PeriodKind, role: Role | undefined) => !!role && INITIATORS[kind].includes(role);
export const canInitiateClose = canSeePeriod;
export const canApprovePeriod = (role: Role | undefined) => !!role && APPROVERS.includes(role);

/** The live state of a year; a year without a record is open. */
export function periodFor(data: HistoricalDataset, ctx: HistoricalContext, kind: PeriodKind, year: number): PeriodRecord {
  return (data.periods ?? []).find(p => own(p, ctx) && p.kind === kind && p.year === year)
    ?? { id: periodId(ctx.tenantId, ctx.schoolSlug, kind, year), tenantId: ctx.tenantId, schoolSlug: ctx.schoolSlug, isSample: false, kind, year, status: "open", revision: 0, events: [] };
}
/** Only an explicit closing locks a year; sample "closed" labels never block corrections. */
export const isPeriodLocked = (data: HistoricalDataset, ctx: HistoricalContext, kind: PeriodKind, year: number) =>
  (data.periods ?? []).some(p => own(p, ctx) && p.kind === kind && p.year === year && p.status === "closed");

export function preCloseChecks(data: HistoricalDataset, ctx: HistoricalContext, kind: PeriodKind, year: number): CloseCheck[] {
  const checks: CloseCheck[] = [];
  if (kind === "financial") {
    const rows = (data.finance ?? []).filter(r => own(r, ctx) && r.financialYear === year);
    const ids = new Set(rows.map(r => r.id));
    checks.push({ key: "pendingFinance", count: rows.filter(r => r.status === "pending").length, blocking: true });
    checks.push({ key: "pendingCorrections", count: (data.corrections ?? []).filter(c => own(c, ctx) && ids.has(c.originalId) && c.status === "pending").length, blocking: true });
    checks.push({ key: "noFinance", count: rows.length ? 0 : 1, blocking: false });
  } else {
    const rows = data.education.filter(r => own(r, ctx) && r.academicYear === year);
    checks.push({ key: "incompleteAssessments", count: rows.filter(r => r.assessments.length === 0).length, blocking: true });
    checks.push({ key: "noEducation", count: rows.length ? 0 : 1, blocking: false });
  }
  return checks;
}
export const checksPass = (checks: CloseCheck[]) => checks.every(c => !c.blocking || c.count === 0);

const NEXT: Record<PeriodAction, { from: PeriodStatus[]; to: PeriodStatus }> = {
  initiated: { from: ["open", "reopened"], to: "closing" },
  reviewed: { from: ["closing"], to: "reviewed" },
  closed: { from: ["reviewed"], to: "closed" },
  reopened: { from: ["closed"], to: "reopened" },
};

/** Builds the next record; the caller still submits it through the validated pipeline. */
export function advancePeriod(current: PeriodRecord, action: PeriodAction, actorId: string, at: string, reason = ""): PeriodRecord {
  return { ...current, status: NEXT[action].to, revision: current.revision + 1, events: [...current.events, { action, actorId, at, reason: reason.trim() }] };
}

export function periodMutationError(next: PeriodRecord, expectedRevision: number, data: HistoricalDataset, ctx: HistoryWriteContext): "denied" | "invalid" | "conflict" | "checks" | "reason" | null {
  if (!ctx.userId || !own(next, ctx) || !["academic", "financial"].includes(next.kind)) return "denied";
  const yearExists = next.kind === "academic" ? data.academicYears.some(y => own(y, ctx) && y.year === next.year) : (data.financialYears ?? []).some(y => own(y, ctx) && y.year === next.year);
  if (!yearExists || next.id !== periodId(ctx.tenantId, ctx.schoolSlug, next.kind, next.year)) return "invalid";
  const current = periodFor(data, ctx, next.kind, next.year);
  if (expectedRevision !== current.revision) return "conflict";
  const event = next.events.at(-1);
  if (!event || next.revision !== current.revision + 1 || next.events.length !== current.events.length + 1 || JSON.stringify(next.events.slice(0, -1)) !== JSON.stringify(current.events)) return "invalid";
  const rule = NEXT[event.action];
  if (!rule || !rule.from.includes(current.status) || next.status !== rule.to) return "conflict";
  if (event.actorId !== ctx.userId || !/^\d{4}-\d{2}-\d{2}/.test(event.at)) return "invalid";
  if (event.action === "closed" || event.action === "reopened") { if (!canApprovePeriod(ctx.role)) return "denied"; }
  else if (!canInitiateClose(next.kind, ctx.role)) return "denied";
  if (event.action === "closed" && !checksPass(preCloseChecks(data, ctx, next.kind, next.year))) return "checks";
  if (event.action === "reopened" && event.reason.length < MIN_REOPEN_REASON) return "reason";
  return null;
}

export const documentYearLocked = (data: HistoricalDataset, ctx: HistoricalContext, date: string) => isPeriodLocked(data, ctx, "academic", academicYearOf(date));

/** One chronological, tenant-owned audit trail from samples and validated history changes. */
export function buildAuditLog(data: HistoricalDataset, ctx: HistoricalContext): AuditEntry[] {
  const base = { tenantId: ctx.tenantId, schoolSlug: ctx.schoolSlug, isSample: false };
  const derived: AuditEntry[] = [
    ...(data.corrections ?? []).filter(c => own(c, ctx)).map(c => ({ ...base, id: `audit-${c.id}`, actorId: c.authorId, action: c.kind, entity: "finance" as const, recordId: c.originalId, at: c.date, details: c.reason })),
    ...(data.documents ?? []).filter(d => own(d, ctx)).flatMap(d => [
      ...d.versions.map(v => ({ ...base, isSample: d.isSample, id: `audit-${d.id}-v${v.number}`, actorId: v.authorId, action: v.number === 1 ? "created" : "versioned", entity: "document" as const, recordId: d.id, at: v.date, details: `${d.title} · ${v.note}` })),
      ...(d.archivedAt ? [{ ...base, isSample: d.isSample, id: `audit-${d.id}-archived`, actorId: d.archivedBy ?? "", action: "archived", entity: "document" as const, recordId: d.id, at: d.archivedAt, details: d.title }] : []),
    ]),
    ...(data.periods ?? []).filter(p => own(p, ctx)).flatMap(p => p.events.map((e, i) => ({ ...base, id: `audit-${p.id}-${i}`, actorId: e.actorId, action: e.action, entity: "period" as const, recordId: `${p.kind}:${p.year}`, at: e.at, details: e.reason }))),
  ];
  return [...(data.audit ?? []).filter(a => own(a, ctx)), ...derived].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}
export function filterAudit(rows: AuditEntry[], f: { entity?: string; actor?: string; from?: string; to?: string; query?: string }) {
  const q = f.query?.trim().toLocaleLowerCase();
  return rows.filter(r => (!f.entity || r.entity === f.entity) && (!f.actor || r.actorId === f.actor) && (!f.from || r.at.slice(0, 10) >= f.from) && (!f.to || r.at.slice(0, 10) <= f.to)
    && (!q || [r.details, r.recordId, r.actorId].some(v => v.toLocaleLowerCase().includes(q))));
}

const ENTITY_HINTS: [RegExp, AuditEntity][] = [
  [/ዓመት|ዘመን|መዝጊያ/, "period"], [/ሰነድ/, "document"], [/ንብረት/, "asset"], [/ፋይናንስ|ገቢ|ወጪ|ክፍያ|ማስተካከያ/, "finance"],
  [/መምህር/, "teacher"], [/አመራር|ኃላፊነት|ሹመት/, "leadership"], [/ተጠቃሚ|መለያ|ፈቃድ|ሚና|ቅንብር/, "permission"], [/ተማሪ|አባል|ምድብ/, "student"],
];
/** Classifies a school action-log row into the audit entity it touched. */
export function auditEntityOf(log: Pick<AuditLog, "module" | "entity">): AuditEntity {
  const text = `${log.entity} ${log.module}`;
  return ENTITY_HINTS.find(([re]) => re.test(text))?.[1] ?? "other";
}
/** The active school's own action log, stamped with its scope; callers pass only that school's dataset. */
export function storeAuditEntries(logs: AuditLog[], ctx: HistoricalContext): AuditEntry[] {
  if (!ctx.tenantId || !ctx.schoolSlug) return [];
  return logs.map(l => ({ id: `log-${l.id}`, tenantId: ctx.tenantId, schoolSlug: ctx.schoolSlug, isSample: false, actorId: l.userId, action: l.action, entity: auditEntityOf(l), recordId: l.entityId, at: l.createdAt, details: [l.module, l.details].filter(Boolean).join(" · ") }));
}

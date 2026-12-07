import type { HistoryOwned } from "./part2";

/** Academic and financial years close independently; each has its own period record. */
export type PeriodKind = "academic" | "financial";
export type PeriodStatus = "open" | "closing" | "reviewed" | "closed" | "reopened";
export type PeriodAction = "initiated" | "reviewed" | "closed" | "reopened";
export interface PeriodEvent { action: PeriodAction; actorId: string; at: string; reason: string }
export interface PeriodRecord extends HistoryOwned {
  kind: PeriodKind; year: number; status: PeriodStatus; revision: number; events: PeriodEvent[];
}
export type AuditEntity = "student" | "teacher" | "leadership" | "finance" | "asset" | "document" | "period" | "permission" | "other";
export interface AuditEntry extends HistoryOwned {
  actorId: string; action: string; entity: AuditEntity; recordId: string; at: string; details: string;
}
export interface CloseCheck { key: "pendingFinance" | "pendingCorrections" | "noFinance" | "incompleteAssessments" | "noEducation"; count: number; blocking: boolean }

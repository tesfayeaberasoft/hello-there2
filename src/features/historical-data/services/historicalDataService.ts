/**
 * Historical data source. Today it serves tenant-stamped demonstration data for designated
 * demo schools only; the Laravel `/api/v1/history` adapter replaces `loadRaw` later.
 */
import type { HistoryMutation } from "../types/part2";
import { isDemoTenant } from "@/lib/rules/tenant-data";
import { buildMockHistoricalData } from "../data/mockHistoricalData";
import { scopeDataset } from "../rules/historicalRules";
import type { HistoricalContext, HistoricalDataset } from "../types/historicalData";

export const EMPTY_HISTORY: HistoricalDataset = {
  academicYears: [], students: [], education: [], leadership: [], departments: [], trends: [],
  counts: { financialReports: 0, archivedDocuments: 0 },
};

const cache = new Map<string, HistoricalDataset>();

function loadRaw(ctx: HistoricalContext): HistoricalDataset {
  if (!isDemoTenant(ctx.schoolSlug)) return EMPTY_HISTORY;
  const key = `${ctx.tenantId}:${ctx.schoolSlug}`;
  let data = cache.get(key);
  if (!data) { data = buildMockHistoricalData(ctx.tenantId, ctx.schoolSlug); cache.set(key, data); }
  return data;
}

export function historicalRawData(ctx: HistoricalContext, changes: HistoryMutation[] = []): HistoricalDataset {
  const raw = loadRaw(ctx);
  const own = changes.filter(m => m.record.tenantId === ctx.tenantId && m.record.schoolSlug === ctx.schoolSlug);
  if (!own.length) return raw;
  const documents = new Map((raw.documents ?? []).map(r => [r.id,r]));
  const corrections = new Map((raw.corrections ?? []).map(r => [r.id,r]));
  const periods = new Map((raw.periods ?? []).map(r => [r.id,r]));
  for(const m of own) { if(m.kind === "document") documents.set(m.record.id,m.record); else if (m.kind === "period") periods.set(m.record.id,m.record); else corrections.set(m.record.id,m.record); }
  return { ...raw, documents:[...documents.values()],corrections:[...corrections.values()],periods:[...periods.values()] };
}
export function getHistoricalData(ctx: HistoricalContext, changes: HistoryMutation[] = []): HistoricalDataset {
  return scopeDataset(historicalRawData(ctx, changes), ctx);
}

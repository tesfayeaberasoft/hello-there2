import type { Assessment, LessonSchedule, SchoolClass } from "@/types/models";
import type { Phase3Mutation } from "@/types/phase3";
/**
 * Offline sync queue persisted in IndexedDB. Each record carries a device-generated `clientUuid`
 * so the server never inserts it twice. When online, writes go straight to the API; when offline
 * they are queued and pushed on reconnect or when the user presses "sync now".
 */
import { create } from "zustand";
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import { api, usingMockApi, type ApiResult, type AssetIssueInput, type AttendanceInput, type AttendanceCorrectionInput, type FinancePaymentInput } from "@/services/api";
import { useDb } from "@/stores/db";
import { isOnlineNow } from "@/hooks/use-online";
import { uuid } from "@/lib/format";
import type { OrganizationChange, SyncItem, SyncKind, TaskStatus } from "@/types/models";
import type { ReturnInput } from "@/lib/rules/assets";
import { useAuth } from "@/stores/auth";
import { useTenant } from "@/stores/tenant";
import { DEFAULT_TENANT_SLUG } from "@/lib/rules/tenant-data";
import { LEGACY_QUEUE_KEY, itemsForScope, queueKey, stampItem, withStatus, type SyncScope } from "@/lib/rules/tenant-isolation";

/** Current (tenant, user) scope from the session; root/legacy routes use tenant null. */
export function currentScope(): SyncScope {
  const { userId, tenantSlug } = useAuth.getState();
  const school = tenantSlug ? useTenant.getState().getSchool(tenantSlug) : undefined;
  return { tenantId: school?.id ?? null, schoolSlug: school ? tenantSlug : null, userId };
}

export type SyncPayload =
  | { kind: "attendance"; data: AttendanceInput }
  | { kind: "attendance_correct"; data: AttendanceCorrectionInput }
  | { kind: "organization_save"; data: OrganizationChange }
  | { kind: "task_update"; data: { id: string; status: TaskStatus } }
  | { kind: "asset_issue"; data: AssetIssueInput }
  | { kind: "asset_return"; data: { issueId: string; input: ReturnInput } }
  | { kind: "finance_payment"; data: FinancePaymentInput }
  | { kind: "phase3_save"; data: Phase3Mutation }
  | { kind: "phase3_read"; data: { id: string } }
  | { kind: "class_save"; data: SchoolClass }
  | { kind: "assessment_save"; data: Omit<Assessment, "id" | "tenant_id"> }
  | { kind: "schedule_save"; data: Omit<LessonSchedule, "id" | "tenant_id"> & { id?: string } }
  | { kind: "schedule_remove"; data: { id: string } };

function send(p: SyncPayload, clientUuid: string): Promise<ApiResult<unknown>> {
  switch (p.kind) {
    case "organization_save": return api.organization.save(p.data, clientUuid);
    case "attendance_correct": return api.attendance.correct(p.data, clientUuid);
    case "phase3_save": return api.phase3.save(p.data,clientUuid);
    case "class_save": return api.classes.save(p.data, clientUuid);
    case "assessment_save": return api.assessments.save(p.data, clientUuid);
    case "schedule_save": return api.schedules.save(p.data, clientUuid);
    case "schedule_remove": return api.schedules.remove(p.data.id, clientUuid);
    case "phase3_read": return api.phase3.read(p.data.id,clientUuid);
    case "attendance":
      return api.attendance.submit({ ...p.data, clientUuid });
    case "task_update":
      return api.tasks.updateStatus(p.data.id, p.data.status, clientUuid);
    case "asset_issue":
      return api.assets.issue(p.data, clientUuid);
    case "asset_return":
      return api.assets.return(p.data.issueId, p.data.input, clientUuid);
    case "finance_payment":
      return api.finance.recordPayment(p.data, clientUuid);
  }
}

interface SyncState {
  items: SyncItem[];
  loaded: boolean;
  syncing: boolean;
  /** IndexedDB key of the scope currently in memory. */
  scopeKey: string | null;
  load: () => Promise<void>;
  /** Drops in-memory items (unsynced data stays in its own scope's IndexedDB slot). */
  reset: () => void;
  enqueue: (payload: SyncPayload, label: string) => Promise<SyncItem>;
  syncNow: () => Promise<{ synced: number; failed: number }>;
  retry: (clientUuid: string) => Promise<void>;
  discard: (clientUuid: string) => void;
  clearSynced: () => void;
}

function persistItems(key: string | null, items: SyncItem[]) {
  if (!key || typeof indexedDB === "undefined") return;
  void idbSet(key, items).catch(() => undefined);
}

export const useSyncQueue = create<SyncState>()((set, get) => {
  const update = (clientUuid: string, patch: Partial<SyncItem>) => {
    const items = get().items.map((i) => (i.clientUuid === clientUuid ? withStatus(i, patch) : i));
    set({ items });
    persistItems(get().scopeKey, items);
  };

  const pushOne = async (item: SyncItem) => {
    update(item.clientUuid, { status: "syncing" });
    const res = await send(item.payload as SyncPayload, item.clientUuid);
    if (res.ok) {
      update(item.clientUuid, { status: "synced" });
      return true;
    }
    const patch: Partial<SyncItem> = { status: res.conflict ? "conflict" : "error", error: res.error };
    update(item.clientUuid, patch);
    return false;
  };

  return {
    items: [],
    loaded: false,
    syncing: false,
    scopeKey: null,
    load: async () => {
      const scope = currentScope();
      const key = queueKey(scope);
      if (get().loaded && get().scopeKey === key) return;
      set({ items: [], loaded: false, scopeKey: key });
      if (typeof indexedDB === "undefined") {
        set({ loaded: true });
        return;
      }
      let stored = (await idbGet<SyncItem[]>(key).catch(() => undefined)) ?? [];
      // One-time adoption of the pre-tenant queue belongs strictly to Baja/legacy scope, never other schools.
      if (scope.schoolSlug === null || scope.schoolSlug === DEFAULT_TENANT_SLUG) {
        const legacy = await idbGet<SyncItem[]>(LEGACY_QUEUE_KEY).catch(() => undefined);
        if (legacy?.length) {
          stored = [...stored, ...legacy.map((i) => stampItem(i, scope))];
          void idbDel(LEGACY_QUEUE_KEY).catch(() => undefined);
        }
      }
      if (get().scopeKey !== key) return; // scope changed while loading
      // Anything interrupted mid-sync goes back to pending; foreign-scope rows are never shown.
      const items = itemsForScope(stored, scope).map((i) => (i.status === "syncing" ? withStatus(i, { status: "pending" }) : i));
      set({ items, loaded: true });
      persistItems(key, items);
    },
    reset: () => set({ items: [], loaded: false, syncing: false, scopeKey: null }),
    enqueue: async (payload, label) => {
      await get().load();
      const scope = currentScope();
      const key = queueKey(scope);
      // Never append into another tenant's/user's queue.
      if (get().scopeKey !== key) set({ items: [], scopeKey: key, loaded: false });
      const item = stampItem(
        {
          clientUuid: uuid(),
          kind: payload.kind as SyncKind,
          label,
          payload,
          createdAt: new Date().toISOString().slice(0, 19),
          status: "pending",
        },
        scope,
      );
      const items = [item, ...get().items];
      set({ items });
      if (typeof indexedDB !== "undefined") await idbSet(key,items);
      return item;
    },
    syncNow: async () => {
      if (get().syncing || !isOnlineNow()) return { synced: 0, failed: 0 };
      if (!get().loaded && get().items.length === 0) await get().load();
      set({ syncing: true });
      let synced = 0;
      let failed = 0;
      const pending = get().items.filter((i) => i.status === "pending" || i.status === "error").reverse();
      for (const item of pending) {
        if (await pushOne(item)) synced++;
        else failed++;
      }
      set({ syncing: false });
      return { synced, failed };
    },
    retry: async (clientUuid) => {
      const item = get().items.find((i) => i.clientUuid === clientUuid);
      if (item && isOnlineNow()) await pushOne(item);
    },
    discard: (clientUuid) => {
      const items = get().items.filter((i) => i.clientUuid !== clientUuid);
      set({ items });
      persistItems(get().scopeKey, items);
    },
    clearSynced: () => {
      const items = get().items.filter((i) => i.status !== "synced");
      set({ items });
      persistItems(get().scopeKey, items);
    },
  };
});

export function unsyncedCount(items: SyncItem[]): number {
  return items.filter((i) => i.status !== "synced").length;
}

export type SubmitOutcome = { ok: true; queued: boolean } | { ok: false; error: string; conflict: boolean };

/** Sends an offline-capable write now, or queues it in IndexedDB when the device is offline. */
export async function submitOrQueue(payload: SyncPayload, label: string): Promise<SubmitOutcome> {
  const queueLocally = async (): Promise<SubmitOutcome> => {
    const item = await useSyncQueue.getState().enqueue(payload, label);
    // The mock adapter reads the on-device store, so pending attendance and organization
    // writes must also read back there. Replays use the same IDs/clientUuid.
    if (usingMockApi()) {
      const db = useDb.getState();
      const result = payload.kind === "attendance" ? db.submitAttendance({ ...payload.data, clientUuid: item.clientUuid })
        : payload.kind === "organization_save" ? db.applyOrganizationChange(payload.data)
        : payload.kind === "class_save" ? db.saveClass(payload.data)
        : payload.kind === "assessment_save" ? db.saveAssessment(payload.data)
        : payload.kind === "schedule_save" ? db.saveSchedule(payload.data)
        : payload.kind === "schedule_remove" ? (db.removeSchedule(payload.data.id), null)
        : payload.kind === "attendance_correct" ? db.correctAttendance(payload.data.id, payload.data.records, payload.data.reason) : null;
      if (result && !result.ok) {
        useSyncQueue.getState().discard(item.clientUuid);
        return { ok: false, error: result.error, conflict: false };
      }
    }
    return { ok: true, queued: true };
  };
  if (!isOnlineNow()) {
    return queueLocally();
  }
  const res = await send(payload, uuid());
  if (res.ok) return { ok: true, queued: false };
  if (res.status === 0) {
    // Network failed mid-request: keep it safe in the queue.
    return queueLocally();
  }
  return { ok: false, error: res.error, conflict: !!res.conflict };
}

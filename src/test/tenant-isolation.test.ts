import { beforeEach, describe, expect, it } from "vitest";
import { useAuth } from "@/stores/auth";
import { useTenant } from "@/stores/tenant";
import { useSyncQueue } from "@/lib/sync-queue";
import { resetTenantSession } from "@/lib/session-isolation";
import {
  isTenantSwitch,
  itemsForScope,
  needsServerVerification,
  queueKey,
  stampItem,
  toServerSyncStatus,
} from "@/lib/rules/tenant-isolation";

const base = { clientUuid: "c1", kind: "task_update" as const, label: "x", payload: {}, createdAt: "2026-01-01T00:00:00", status: "pending" as const };

beforeEach(() => {
  useSyncQueue.getState().reset();
  useAuth.getState().clear();
});

describe("tenant-aware queue metadata", () => {
  it("stamps tenant_id, school_slug, user_id and sync_status", () => {
    const item = stampItem(base, { tenantId: "school-bontu", schoolSlug: "bontu", userId: "u1" });
    expect(item).toMatchObject({ tenant_id: "school-bontu", school_slug: "bontu", user_id: "u1", sync_status: "pending", clientUuid: "c1" });
  });

  it("maps UI statuses to pending | synced | conflict | failed", () => {
    expect(toServerSyncStatus("syncing")).toBe("pending");
    expect(toServerSyncStatus("error")).toBe("failed");
    expect(toServerSyncStatus("conflict")).toBe("conflict");
    expect(toServerSyncStatus("synced")).toBe("synced");
  });

  it("keeps financial records pending server verification until synced", () => {
    expect(needsServerVerification({ kind: "finance_payment", status: "pending" })).toBe(true);
    expect(needsServerVerification({ kind: "finance_payment", status: "synced" })).toBe(false);
    expect(needsServerVerification({ kind: "attendance", status: "pending" })).toBe(false);
  });

  it("uses a separate storage key per school and user", () => {
    const a = queueKey({ tenantId: "school-bontu", schoolSlug: "bontu", userId: "u1" });
    expect(a).not.toBe(queueKey({ tenantId: "school-woliso", schoolSlug: "woliso", userId: "u1" }));
    expect(a).not.toBe(queueKey({ tenantId: "school-bontu", schoolSlug: "bontu", userId: "u2" }));
  });

  it("enqueue records the active school and user", async () => {
    useAuth.getState().setSession("u1", "tok", "bontu");
    const item = await useSyncQueue.getState().enqueue({ kind: "task_update", data: { id: "t1", status: "done" } as never }, "x");
    expect(item).toMatchObject({ tenant_id: "school-bontu", school_slug: "bontu", user_id: "u1", sync_status: "pending" });
    expect(item.clientUuid).toBeTruthy();
  });
});

describe("logout and school switch isolation", () => {
  it("filters out rows from another school", () => {
    const mine = stampItem(base, { tenantId: "school-bontu", schoolSlug: "bontu", userId: "u1" });
    const other = stampItem({ ...base, clientUuid: "c2" }, { tenantId: "school-woliso", schoolSlug: "woliso", userId: "u1" });
    expect(itemsForScope([mine, other], { tenantId: "school-bontu", schoolSlug: "bontu", userId: "u1" })).toEqual([mine]);
  });

  it("detects a switch only between two different schools", () => {
    expect(isTenantSwitch("bontu", "woliso")).toBe(true);
    expect(isTenantSwitch("bontu", "bontu")).toBe(false);
    expect(isTenantSwitch(null, "woliso")).toBe(false);
  });

  it("sign-out clears session and the in-memory queue", async () => {
    useAuth.getState().setSession("u1", "tok", "bontu");
    useTenant.getState().setActiveSlug("bontu");
    await useSyncQueue.getState().enqueue({ kind: "task_update", data: { id: "t1", status: "done" } as never }, "x");
    resetTenantSession();
    expect(useSyncQueue.getState().items).toHaveLength(0);
    expect(useAuth.getState()).toMatchObject({ userId: null, token: null, tenantSlug: null });
    expect(useTenant.getState().activeSlug).toBeNull();
  });

  it("a new school's queue never contains the previous school's items", async () => {
    useAuth.getState().setSession("u1", "tok", "bontu");
    await useSyncQueue.getState().enqueue({ kind: "task_update", data: { id: "t1", status: "done" } as never }, "a");
    useAuth.getState().setSession("u2", "tok2", "woliso");
    const item = await useSyncQueue.getState().enqueue({ kind: "task_update", data: { id: "t2", status: "done" } as never }, "b");
    const items = useSyncQueue.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.clientUuid).toBe(item.clientUuid);
    expect(items[0]?.tenant_id).toBe("school-woliso");
  });
});

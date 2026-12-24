import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// ตัวแปลฝั่ง server อ่านคุกกี้ภาษา — ไม่มีคุกกี้ = ไทย
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

// server actions ผูกกับ session/headers ของ Next — ในเทสต์ระดับ component ใช้ตัวแทนเปล่า
vi.mock("../../app/(shell)/hr/actions", () => {
  const noop = async () => {};
  return {
    clearOrphanSlotAction: noop,
    resyncBiometricAction: noop,
    retryBiometricJobAction: noop,
    updateBiometricSettingsAction: noop,
    importExistingBiometricAction: noop,
    saveBiometricAccessAction: noop,
  };
});

import { BiometricSyncPanel, SYNC_STATUS } from "../../app/(shell)/hr/settings/devices/biometric-sync-panel";
import type { BiometricSettings, SyncJob } from "./lib/api";

/**
 * ทดสอบระดับ component (render ฝั่ง server) — ไม่ใช่ browser E2E
 * ไม่มี Playwright ในโปรเจกต์; ต้องทำ browser E2E ตอน UAT ตามคู่มือ 10-uat-checklist
 */
const settings = (o: Partial<BiometricSettings> = {}): BiometricSettings => ({
  company_id: "c1", server_feature_enabled: false, central_storage_enabled: false, pdpa_approved_at: null,
  pdpa_approval_note: "", default_access_mode: "ALL_DEVICES", retention_days_after_termination: 0,
  auto_delete_on_termination: true, retry_max_attempts: 5, retry_backoff_seconds: 60, offline_after_seconds: 180,
  sync_command_ttl_seconds: 600, deletion_command_ttl_hours: 24, enroll_command_ttl_seconds: 600, reconcile_interval_seconds: 300, ...o,
});
const job = (o: Partial<SyncJob>): SyncJob => ({
  id: "j1", template_id: "t1", employment_id: "e1", device_id: "d1", template_slot: 3, status: "SYNCED", stored_status: "SYNCED",
  is_source: false, attempts: 1, max_attempts: 5, next_attempt_at: "2026-01-01T00:00:00Z", last_error: null,
  last_attempt_at: null, synced_at: null, updated_at: "2026-01-01T00:00:00Z", ...o,
});
const render = async (p: Partial<Parameters<typeof BiometricSyncPanel>[0]> = {}) =>
  renderToStaticMarkup(
    // component เป็น async (โหลดคำแปลก่อน) — เรียกตรงแล้วค่อยวาด
    await BiometricSyncPanel({
      settings: settings(), overview: null, jobs: [], events: [], mismatches: [], companyId: "c1",
      deviceCode: new Map([["d1", "GLT-003"]]), employmentName: new Map([["e1", "สมชาย"]]), canManage: true, ...p,
    }),
  );

describe("BiometricSyncPanel", () => {
  it("renders nothing without read permission", async () => {
    expect(await render({ settings: null })).toBe("");
  });

  it("flag OFF: says the feature is off and behaves as before", async () => {
    const html = await render();
    expect(html).toContain("ปิดอยู่");
    expect(html).toContain("BIOMETRIC_SYNC_ENABLED");
  });

  it("flag ON: shows live state", async () => {
    const html = await render({ settings: settings({ server_feature_enabled: true, central_storage_enabled: true, pdpa_approved_at: "2026-01-01T00:00:00Z" }) });
    expect(html).toContain("เปิดใช้งาน");
  });

  it("read-only user sees no settings form", async () => {
    expect(await render({ canManage: false })).not.toContain('name="central_storage_enabled"');
    expect(await render({ canManage: true })).toContain('name="central_storage_enabled"');
  });

  it("every sync status has a Thai label", async () => {
    for (const v of Object.values(SYNC_STATUS)) expect(v.label.length).toBeGreaterThan(0);
  });

  it("shows failed job with its status label, device code and employee name — and no template material", async () => {
    const html = await render({
      settings: settings({ server_feature_enabled: true, central_storage_enabled: true }),
      jobs: [job({ status: "FAILED", stored_status: "FAILED", last_error: "HASH_MISMATCH" })],
      mismatches: [{ device_id: "d1", kind: "ORPHAN_ON_SENSOR", template_slot: 9, employment_id: null, detail: "slot 9" }],
    });
    expect(html).toContain(SYNC_STATUS.FAILED.label);
    expect(html).toContain("GLT-003");
    expect(html).toContain("สมชาย");
    expect(html).toContain("slot กำพร้า");
    expect(html).not.toMatch(/ciphertext|wrapped_dek|private_key|envelope/i);
  });
});

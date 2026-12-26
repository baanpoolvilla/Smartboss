import type { NextRequest } from "next/server";
import { requireOrg } from "@smartboss/auth";

import { isValidStoreKey, readStoreVersions } from "@/modules/report_task/lib/db/org-store";
import { isFixedVersionKey, isPlainStoreKey, readPlainStorePayloads, readStorePayload } from "@/modules/report_task/lib/db/store-read";

/**
 * อ่านหลาย store ในคำขอเดียว — ตอนเข้าโมดูลรายงานและงาน ServerStoreSync ~25 ตัวเคยยิง
 * GET /api/report-task/store/<key> พร้อมกันคนละคำขอ เซิร์ฟเวอร์ 2 core ต้องตรวจ session/ผ่าน proxy
 * ทีละคำขอแล้วเข้าคิว ⇒ คีย์เล็ก ๆ ที่ควรเสร็จในไม่กี่สิบ ms ใช้ 0.3–0.9 วิ บางทีเกิน 1–3 วิ
 * (slow-pages.sh 2026-10-11) — ตอนนี้ client รวมคีย์ที่โหลดพร้อมกันส่งมาที่นี่ทีเดียว
 * (lib/store-batch.ts) · อ่านอย่างเดียว การเขียน/poll ยังเป็นรายคีย์เหมือนเดิม
 *
 * GET ?versions=a,b,c → { versions: { a: 3, ... } } — รอบเช็คสำรองของทุก store ถามรวมทีเดียว (26/12/2569 เดิม ~30 คำขอพร้อมกันทุกนาทีต่อแท็บ)
 *
 * GET ?keys=a,b,c → { stores: { a: { data, version }, ... } } — คีย์ที่อ่านพลาดไม่อยู่ในผล
 * (client ย้อนไปอ่านคีย์นั้นแบบเดิมเอง) · ฟีดรายงาน (หลาย MB) client ไม่ส่งมาทางนี้
 */
export const dynamic = "force-dynamic";

const MAX_KEYS = 40;
/** อ่านพร้อมกันทีละไม่กี่คีย์ — ไม่ให้คำขอเดียวยึด connection pool ของ Prisma หมด */
const PARALLEL = 4;

export async function GET(request: NextRequest) {
  const session = await requireOrg();
  const ask = request.nextUrl.searchParams.get("versions");
  if (ask !== null) {
    const wanted = [...new Set(ask.split(",").filter(Boolean))];
    if (wanted.length === 0 || wanted.length > MAX_KEYS || !wanted.every(isValidStoreKey)) {
      return Response.json({ error: "คีย์ไม่ถูกต้อง" }, { status: 400 });
    }
    const stored = wanted.filter((key) => !isFixedVersionKey(key));
    const found = stored.length ? await readStoreVersions(session.orgId, stored) : new Map<string, number>();
    // คีย์ที่ version คงที่ตอบ 1 เหมือน GET รายคีย์
    const versions = Object.fromEntries(wanted.map((key) => [key, isFixedVersionKey(key) ? 1 : (found.get(key) ?? 0)]));
    return Response.json({ versions }, { headers: { "Cache-Control": "no-store" } });
  }
  const keys = [...new Set((request.nextUrl.searchParams.get("keys") ?? "").split(",").filter(Boolean))];
  if (keys.length === 0 || keys.length > MAX_KEYS || !keys.every(isValidStoreKey)) {
    return Response.json({ error: "คีย์ไม่ถูกต้อง" }, { status: 400 });
  }

  const stores: Record<string, { data: unknown; version: number }> = {};
  // คีย์ธรรมดาอ่านรวมคิวรีเดียว — อ่านชุดรวมพลาด = ย้อนไปอ่านทีละคีย์แบบเดิม (พลาดคีย์ไหนหายแค่คีย์นั้น)
  const plain = keys.filter(isPlainStoreKey);
  let rest = keys.filter((key) => !isPlainStoreKey(key));
  const batch = async () => {
    if (plain.length === 0) return;
    try {
      for (const [key, { payload, version }] of await readPlainStorePayloads(session.orgId, plain)) stores[key] = { data: payload, version };
    } catch (err) {
      console.error("[report-task/stores] batch read failed", err);
      rest = [...rest, ...plain];
    }
  };
  await batch();

  let next = 0;
  async function worker() {
    while (next < rest.length) {
      const key = rest[next++]!;
      try {
        const { payload, version } = await readStorePayload(session.orgId, session.userId, key);
        stores[key] = { data: payload, version };
      } catch (err) {
        console.error(`[report-task/stores] read ${key} failed`, err);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, rest.length) }, worker));

  return Response.json({ stores }, { headers: { "Cache-Control": "no-store" } });
}

"use client";

import { TWO_FACTOR_REQUIRED_HEADER, TWO_FACTOR_SETUP_PATH, TWO_FACTOR_SETUP_URL } from "@smartboss/auth/two-factor-policy";

/**
 * ต่ออายุ session ฝั่งหน้าเว็บ — ใช้ร่วมกันระหว่างตัวต่ออายุตามเวลา (components/shell/session-refresher.tsx)
 * กับ fetch ที่เจอ 401
 *
 * ทำไมต้องระวังความถี่: ทุกครั้งที่ต่ออายุ refresh token ใบเก่าจะใช้ไม่ได้อีก ถ้าคำตอบไปไม่ถึงเครื่อง
 * (แอปถูกพัก/โหลดหน้าใหม่กลางคัน) เครื่องจะถือใบเก่าค้าง — เซิร์ฟเวอร์กู้ให้ได้ 5 นาที
 * (packages/auth/refresh.ts) แต่ยิ่งหมุนน้อยยิ่งดี จึง:
 *  - ต่ออายุเฉพาะตอน access token ใกล้หมด (อ่านเวลาจาก cookie sb_access_exp)
 *  - ทุกแท็บใช้กุญแจเดียวกัน (Web Locks) — แท็บแรกต่ออายุ แท็บอื่นเห็นเวลาใหม่แล้วไม่ต้องทำซ้ำ
 */

const EXP_COOKIE = "sb_access_exp";

/** เซิร์ฟเวอร์ตอบ 403 เพราะยังไม่เปิดยืนยันตัวตน 2 ชั้น (เช่น เพิ่งถูกบังคับระหว่างเปิดเว็บค้างไว้) → พาไปหน้าตั้งค่า */
function goSetupTwoFactor(res: Response): void {
  if (res.status !== 403 || !res.headers.has(TWO_FACTOR_REQUIRED_HEADER)) return;
  if (!window.location.pathname.startsWith(TWO_FACTOR_SETUP_PATH)) window.location.assign(TWO_FACTOR_SETUP_URL);
}
/** ต่ออายุเมื่อเหลือน้อยกว่านี้ */
export const REFRESH_BEFORE_MS = 3 * 60_000;

export type RefreshOutcome = "ok" | "expired" | "error";

/** access token เหลืออีกกี่ ms — null = ไม่รู้ (ไม่มี cookie: หมดแล้ว หรือ session เก่าก่อนมี cookie นี้) */
export function accessMsLeft(): number | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)sb_access_exp=(\d+)/);
  return m ? Number(m[1]) - Date.now() : null;
}

export function needsRefresh(): boolean {
  const left = accessMsLeft();
  return left === null || left < REFRESH_BEFORE_MS;
}

let inflight: Promise<RefreshOutcome> | null = null;

async function doRefresh(force: boolean): Promise<RefreshOutcome> {
  // อีกแท็บเพิ่งต่ออายุให้ระหว่างรอกุญแจ — ไม่ต้องหมุนซ้ำ
  if (!force && !needsRefresh()) return "ok";
  try {
    const res = await fetch("/api/auth/refresh", { method: "POST" });
    if (res.ok) return "ok";
    return res.status === 401 ? "expired" : "error";
  } catch {
    return "error";
  }
}

/**
 * ต่ออายุ (ครั้งเดียวพร้อมกันทั้งแท็บนี้ และทีละแท็บข้ามแท็บ)
 * force = เซิร์ฟเวอร์เพิ่งตอบ 401 — ต่ออายุแม้ cookie เวลาบอกว่ายังไม่หมด (เช่น นาฬิกาเครื่องเพี้ยน)
 */
export function refreshSession(force = false): Promise<RefreshOutcome> {
  if (inflight) return inflight;
  const run = () => doRefresh(force);
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  const viaLock = async (): Promise<RefreshOutcome> => (locks ? await locks.request(EXP_COOKIE, run) : run());
  const p = viaLock().finally(() => {
    inflight = null;
  });
  inflight = p;
  return p;
}

let installed = false;
let onExpired: (() => void) | null = null;

/** เหลือน้อยกว่านี้ถือว่าไม่ทันส่งบันทึก — ต่ออายุก่อนส่ง */
const ACTION_MIN_LEFT_MS = 5_000;

function isServerAction(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  if (!headers) return false;
  if (headers instanceof Headers) return headers.has("next-action");
  if (Array.isArray(headers)) return headers.some(([key]) => key.toLowerCase() === "next-action");
  return Object.keys(headers).some((key) => key.toLowerCase() === "next-action");
}

/**
 * ครอบ window.fetch: คำขอ /api ของเว็บนี้ที่ได้ 401 (access token หมดระหว่างแท็บถูกพัก) → ต่ออายุแล้วลองใหม่
 * หนึ่งครั้ง แทนที่ทุกโมดูลจะขึ้น "โหลดข้อมูลไม่สำเร็จ" · ต่ออายุไม่ได้จริง (session หมด) → onExpired
 */
export function installAuthFetch(expired: () => void): void {
  onExpired = expired;
  if (installed || typeof window === "undefined") return;
  installed = true;
  const send = window.fetch.bind(window);
  // ตัวจำกัดคำขอ (lib/api-rate-limit.ts) ตอบก่อนคำขอเริ่มทำงาน ส่งซ้ำจึงไม่บันทึกสองครั้ง — รอ 1–2 วินาทีแล้วลองใหม่หนึ่งครั้ง
  const original = async (input: RequestInfo | URL, init?: RequestInit) => {
    const again = input instanceof Request ? input.clone() : input;
    const res = await send(input, init);
    if (res.status !== 429 || !res.headers.has("x-sb-rate-limited")) return res;
    await new Promise((resolve) => setTimeout(resolve, 1000 + Math.random() * 1000));
    return send(again, init);
  };

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const sameOrigin = url.origin === window.location.origin;
    const action = sameOrigin && isServerAction(input, init);
    const guarded = action || (sameOrigin && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth/"));
    if (!guarded) return send(input, init);

    // กดบันทึกตอน token หมด/กำลังจะหมด → ต่ออายุให้เสร็จก่อนค่อยส่ง (ถ้าพลาด proxy ตอบ 401 แล้วลองซ้ำด้านล่าง)
    if (action) {
      const left = accessMsLeft();
      if (left === null || left < ACTION_MIN_LEFT_MS) await refreshSession(true);
    }

    // Request ที่มี body อ่านได้ครั้งเดียว — เก็บสำเนาไว้ลองใหม่
    const retryInput = input instanceof Request ? input.clone() : input;
    const res = await original(input, init);
    goSetupTwoFactor(res);
    if (res.status !== 401) return res;

    const outcome = await refreshSession(true);
    if (outcome === "ok") return original(retryInput, init);
    if (outcome === "expired") onExpired?.();
    return res;
  };
}

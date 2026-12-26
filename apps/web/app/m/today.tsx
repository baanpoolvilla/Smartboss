"use client";

import { MyMonthCard } from "./my-month-card";
import { useT, useWorkerLang } from "./worker-lang";
import type { WorkerTextKey } from "@/modules/daily_worker/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { MapBoundary } from "./map-boundary";
import { TWO_FACTOR_REQUIRED_CODE } from "@smartboss/auth/two-factor-policy";
import { checkinFlagLabel } from "@/modules/hr/lib/checkin-flags";
import { CLOCK_CHANGED_EVENT, clockState } from "@/modules/hr/lib/clock-state";
import { DesktopQr, useIsDesktop } from "./desktop-qr";
import { recentPosition, rememberPosition } from "./last-position";
import { CheckinIssueReport } from "./checkin-issue-report";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";
/**
 * ต้องโหลดแบบ `ssr: false` เท่านั้น — ห้ามเปลี่ยนเป็น static import เด็ดขาด
 *
 * `checkin-map.tsx` import ไลบรารี leaflet ที่หน้า module อ่านค่า `window`
 * ทันทีตอนโหลดโมดูล (ไม่ใช่ตอนถูกเรียกใช้) ⇒ ต่อให้ตัวคอมโพเนนต์มี "use client"
 * กำกับไว้ Next ก็ยังรันผ่าน server ครั้งแรกเพื่อสร้าง HTML อยู่ดี (route
 * `/m` เป็น dynamic) แล้ว `window is not defined` ทำให้ทั้งหน้าล้มเป็น 500
 * — เจอจริงตอน deploy ขึ้น production ครั้งแรก (ทดสอบตอน build ไม่เจอเพราะ
 * `next build` ไม่ prerender หน้าที่ตั้ง force-dynamic ไว้)
 */
const CheckinMap = dynamic(() => import("./checkin-map").then((m) => m.CheckinMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-56 w-full items-center justify-center rounded-(--radius) border border-(--line) bg-(--bg-soft) text-sm text-(--ink-soft)">
      <MapLoadingText />
    </div>
  ),
});

/**
 * หน้า "วันนี้" — จอเดียวที่พนักงานหน้างานเปิดบ่อยที่สุด
 *
 * ออกแบบให้กดได้ด้วยนิ้วโป้งข้างเดียวกลางแดด: ปุ่มเดียวเต็มความกว้าง
 * ตัวหนังสือใหญ่ ไม่มีเมนู ไม่มีอะไรให้เลือกผิด
 */

interface DayEvent {
  id: string;
  capturedAt: string;
  intent: string;
  sourceType: string;
  lateMinutes: number;
}

interface TodayData {
  date: string;
  displayName: string;
  events: DayEvent[];
  /** กะข้ามคืน: เข้าไว้ตั้งแต่เมื่อวานแล้วยังไม่ออก (ดู /api/m/today) */
  carriedIn?: DayEvent | null;
  /** กะของวันนี้ (ไม่มีกะ/อ่านไม่ได้ = null) */
  shift?: { name: string; startMinutes: number; endMinutes: number; restDay: boolean } | null;
}

function MapLoadingText() {
  return <>{useT()("mapLoading")}</>;
}

type T = ReturnType<typeof useT>;

function hhmmOfMinutes(m: number): string {
  const v = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}

function durationLabel(minutes: number, t: T): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} ${t("hours")}${m > 0 ? ` ${m} ${t("minutes")}` : ""}` : `${m} ${t("minutes")}`;
}

/**
 * นาฬิกาเดินบนหน้าลงเวลา + บอกเวลากะ — กดถูกจังหวะ ไม่เผลอกดออกก่อนเวลาเลิก
 * ("อยากให้มีเวลาบอกด้วยว่ากี่โมง จะได้กดถูก เพื่อกดออกก่อน…")
 * เวลาบนจอเป็นเวลาเครื่อง (เวลาที่ระบบบันทึกจริงเป็นของเซิร์ฟเวอร์ ต่างกันไม่กี่วินาที)
 * เทียบกะเฉพาะกะของวันนี้ — ค้างจากกะข้ามคืนเมื่อวาน (carriedIn) ไม่บอกเวลากะ เดี๋ยวคิดผิดวัน
 */
function ShiftClock({ shift, open, overnight, finished }: { shift: TodayData["shift"]; open: boolean; overnight: boolean; finished: boolean }) {
  const t = useT();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const time = now
    ? now.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    : "--:--:--";

  let hint: { text: string; tone: "ok" | "warn" | "soft" } | null = null;
  if (now && shift && !shift.restDay && !overnight && !finished) {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const start = shift.startMinutes;
    const end = shift.endMinutes > start ? shift.endMinutes : shift.endMinutes + 1440; // ข้ามคืน = เลิกพรุ่งนี้
    if (open) {
      hint =
        nowMin < end
          ? { text: t("beforeEnd", { time: hhmmOfMinutes(end), left: durationLabel(end - nowMin, t) }), tone: "warn" }
          : { text: t("afterEnd", { time: hhmmOfMinutes(end) }), tone: "ok" };
    } else {
      hint =
        nowMin < start
          ? { text: t("beforeStart", { time: hhmmOfMinutes(start), left: durationLabel(start - nowMin, t) }), tone: "soft" }
          : nowMin < end
            ? { text: t("afterStart", { time: hhmmOfMinutes(start), late: durationLabel(nowMin - start, t) }), tone: "warn" }
            : null;
    }
  }

  return (
    <div className="flex flex-col items-center gap-1 rounded-2xl border border-(--line) bg-(--bg-soft) px-3 py-3 text-center">
      <p className="text-xs text-(--ink-soft)">{t("timeNow")}</p>
      <p className="text-4xl font-bold tabular-nums tracking-tight">{time}</p>
      {shift && !shift.restDay && (
        <p className="text-xs text-(--ink-soft)">
          {t("shift")}{shift.name ? ` ${shift.name}` : ""} · {hhmmOfMinutes(shift.startMinutes)}–{hhmmOfMinutes(shift.endMinutes)}
        </p>
      )}
      {shift?.restDay && <p className="text-xs text-(--ink-soft)">{t("restDayToday")}</p>}
      {hint && (
        <p
          className="mt-0.5 rounded-full px-3 py-1 text-xs font-semibold"
          style={
            hint.tone === "ok"
              ? { background: "color-mix(in srgb, var(--tone-ok) 12%, transparent)", color: "var(--tone-ok)" }
              : hint.tone === "warn"
                ? { background: "color-mix(in srgb, var(--tone-warn) 14%, transparent)", color: "var(--tone-warn)" }
                : { background: "var(--bg)", color: "var(--ink-soft)" }
          }
        >
          {hint.text}
        </p>
      )}
    </div>
  );
}

type Submitting = "idle" | "locating" | "sending";

/** แตะแรกของปุ่มลงเวลาค้างรอแตะยืนยันได้นานเท่านี้ — ดู `armed` ใน Today */
const ARM_MS = 4000;
/**
 * บันทึกสำเร็จแล้ว ปุ่มใหญ่ค้างเป็น "✓ เข้างานแล้ว 06:48" กี่มิลลิวินาที (แตะไม่มีผล) ก่อนกลับเป็นปุ่มถัดไป
 * เดิมบันทึกเสร็จปุ่มเปลี่ยนเป็น "ออกงาน" ทันที คนคิดว่ายังไม่ติด กดต่อเลยได้ออกงาน 3 วินาทีหลังเข้า (30 ต.ค. 69)
 */
const SAVED_MS = 5000;

/** วงกลม 2 วงบนปุ่มลงเวลา — บอกว่าต้องกด 2 ครั้ง และกดไปแล้วกี่ครั้ง */
function TapSteps({ done }: { done: 0 | 1 }) {
  return (
    <span className="flex items-center gap-1.5 text-sm font-semibold" aria-hidden>
      {[1, 2].map((n) => (
        <span
          key={n}
          className={`flex h-6 w-6 items-center justify-center rounded-full border-2 border-white ${
            n <= done ? "bg-white text-(--app-strong)" : "text-white"
          }`}
        >
          {n <= done ? "✓" : n}
        </span>
      ))}
      <style>{"@keyframes sb-arm-drain{from{transform:scaleX(1)}to{transform:scaleX(0)}}"}</style>
    </span>
  );
}

const INTENT_KEY: Record<string, WorkerTextKey> = {
  CLOCK_IN: "clockIn",
  CLOCK_OUT: "clockOut",
  BREAK_START: "breakStart",
  BREAK_END: "breakEnd",
  AUTO: "clockAuto",
};
const intentLabel = (t: T, intent: string) => (INTENT_KEY[intent] ? t(INTENT_KEY[intent]!) : intent);

// คำอธิบายธงความเสี่ยงอยู่ที่ modules/hr/lib/checkin-flags.ts (ใช้ร่วมกับหน้าคิวตรวจของ HR)

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function readPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

/**
 * หาตำแหน่งแบบมีทางสำรอง — คืน `denied` แยกไว้ เพื่อบอกวิธีเปิดสิทธิ์ (ไม่ใช่ส่งไปแบบไม่มีพิกัดเงียบ ๆ)
 *
 * รอบแรกขอ GPS แม่น ๆ 12 วิ · ในอาคาร/ใต้หลังคา GPS มักหาไม่ทันเวลา ⇒ รอบสองยอมรับตำแหน่งจาก
 * Wi-Fi/เสาสัญญาณ หรือที่เครื่องเพิ่งหาไว้ไม่เกิน 1 นาที (แผนที่บนจอเพิ่งหาไปก่อนกดพอดี)
 * — พิกัดหยาบยังดีกว่าไม่มีเลย ตัวตัดสินฝั่งระบบบุคคลเผื่อความคลาดเคลื่อนให้อยู่แล้ว
 */
async function getPosition(): Promise<{ position: GeolocationPosition | null; denied: boolean }> {
  if (!navigator.geolocation) return { position: null, denied: false };
  // แผนที่บนจอเพิ่งหาตำแหน่งได้ไม่เกิน 1 นาที — ใช้ตัวนั้น ไม่ขอ GPS ซ้ำ (iPhone ถามอนุญาตทุกครั้งที่ขอ)
  const recent = recentPosition();
  if (recent) return { position: recent, denied: false };
  try {
    const position = await readPosition({ enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 });
    rememberPosition(position); // แผนที่ที่รอสิทธิ์อยู่วาดตาม (checkin-map.tsx)
    return { position, denied: false };
  } catch (error) {
    if ((error as GeolocationPositionError).code === 1) return { position: null, denied: true };
  }
  try {
    const position = await readPosition({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 });
    rememberPosition(position);
    return { position, denied: false };
  } catch (error) {
    return { position: null, denied: (error as GeolocationPositionError).code === 1 };
  }
}

/** ข้อความสอนเปิดสิทธิ์ตำแหน่ง — แยก iPhone / Android เพราะเมนูอยู่คนละที่ */
function locationHelp(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return "ยังไม่ได้อนุญาตให้ใช้ตำแหน่ง — เปิดที่ การตั้งค่า › ความเป็นส่วนตัวและความปลอดภัย › บริการหาตำแหน่ง › Safari หรือ LINE › ขณะใช้แอป แล้วลองใหม่";
  }
  if (/Android/i.test(ua)) {
    return "ยังไม่ได้อนุญาตให้ใช้ตำแหน่ง — แตะไอคอนแม่กุญแจข้างช่องที่อยู่เว็บ › สิทธิ์ › ตำแหน่ง › อนุญาต (ถ้าใช้ใน LINE: ตั้งค่าเครื่อง › แอป › LINE › สิทธิ์ › ตำแหน่ง) แล้วลองใหม่";
  }
  return "ยังไม่ได้อนุญาตให้ใช้ตำแหน่ง — อนุญาตตำแหน่งให้เว็บนี้ในการตั้งค่าเบราว์เซอร์ แล้วลองใหม่ (แนะนำให้ลงเวลาจากมือถือ)";
}

/**
 * ย่อรูปก่อนส่ง — ระบบบุคคลรับคำขอได้ไม่เกิน 1MB (workforce bootstrap bodyLimit) แต่รูปจากกล้องมือถือ
 * 2–5MB (เป็น base64 ใหญ่ขึ้นอีกหนึ่งในสาม) ⇒ ไม่ย่อ = ลงเวลาแบบบังคับรูปล้มทุกครั้ง
 * ย่อด้านยาวเหลือ 1280px JPEG แล้วลดทีละขั้นจนต่ำกว่า ~600KB (หน้าคนยังชัดพอให้ HR ตรวจ)
 */
const PHOTO_TARGET_BYTES = 600 * 1024;
async function compressPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(document.cookie.includes("sb_lang=en") ? "Could not read the photo" : "อ่านไฟล์รูปไม่สำเร็จ"));
      img.src = url;
    });
    const steps = [[1280, 0.8], [1024, 0.7], [800, 0.6], [640, 0.5]] as const;
    let base64 = "";
    for (const [maxSide, quality] of steps) {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      if (base64.length * 0.75 <= PHOTO_TARGET_BYTES) break;
    }
    return base64;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const PROOFS_KEY = "sb-checkin-attempt-proofs";

export function Today({
  userName,
  showFriendHint,
  showMyMonth = true,
  buttonFirst = false,
}: {
  userName: string;
  showFriendHint: boolean;
  /** การ์ด "เดือนนี้ของฉัน" ของคนงาน — ปิดในหน้าลงเวลาของโมดูลคนงาน (มีเมนู "เข้าออกของฉัน" แยกแล้ว) */
  showMyMonth?: boolean;
  /** หน้า /hr/clock บนมือถือมีแถบเมนูล่างบังท้ายจอ — ย้ายปุ่มขึ้นมาต่อจากแผนที่ให้เห็นโดยไม่ต้องเลื่อน */
  buttonFirst?: boolean;
}) {
  const tx = useOfficeUiTx();
  const t = useT();
  const lang = useWorkerLang();
  const [data, setData] = useState<TodayData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /**
   * บัญชีนี้ยังไม่ถูกผูกกับทะเบียนพนักงานของ workforce
   *
   * เกิดกับบัญชีผู้ดูแลระบบที่ไม่ได้เป็นพนักงานจริง — กดปุ่มไปก็ล้มทุกครั้ง
   * เพราะฝั่ง workforce ต้องมี employment_id ถึงจะเปิด session ลงเวลาได้
   * ⇒ ปิดปุ่มไปเลยดีกว่าปล่อยให้กดแล้วเจอ error ซ้ำ ๆ โดยไม่รู้ว่าต้องทำอะไร
   */
  const [noEmployment, setNoEmployment] = useState(false);
  const [state, setState] = useState<Submitting>("idle");
  const [message, setMessage] = useState<{ tone: "ok" | "warn" | "bad"; text: string } | null>(
    null,
  );
  const photoInput = useRef<HTMLInputElement>(null);
  /** เก็บเจตนาไว้ระหว่างที่ผู้ใช้ไปเปิดกล้อง แล้วยิงใหม่ทั้งก้อนตอนได้รูป */
  // state ไม่ใช่ ref — ข้อความบนปุ่ม "ถ่ายรูปเพื่อ…" อ่านค่านี้ตอน render
  const [pendingIntent, setPendingIntent] = useState<"CLOCK_IN" | "CLOCK_OUT">("CLOCK_IN");
  /**
   * บริษัทบังคับรูป — โชว์ปุ่ม "ถ่ายรูป" ให้ผู้ใช้กดเอง แทนสั่งเปิดกล้องจากโค้ด
   * iPhone (Safari/LINE) ยอมเปิดกล้องเฉพาะเมื่อมาจากการแตะของผู้ใช้โดยตรง — เดิมสั่ง `.click()`
   * หลังรอเซิร์ฟเวอร์ตอบ ซึ่ง iOS ไม่นับว่าเป็นการแตะแล้ว กล้องไม่เปิด ลงเวลาไม่ได้เลย
   */
  const [needsPhoto, setNeedsPhoto] = useState(false);
  /**
   * กดสองจังหวะ — แตะแรกแค่ "เตรียม" (ปุ่มเปลี่ยนเป็น "แตะอีกครั้งเพื่อยืนยัน…") แตะที่สองถึงลงเวลาจริง
   * ปุ่มใหญ่เลื่อนไปชิดแถบเมนูล่าง นิ้วที่จะกดเมนูไปโดนปุ่มแล้วลงเวลา/ออกงานไปเลย ("ไปกดเมนูอื่นต้องมีคนกดโดน
   * ลงเวลาเข้างานออกงานแน่ๆ") · ไม่แตะซ้ำภายใน ARM_MS = กลับเป็นปุ่มปกติเอง
   */
  const [armed, setArmed] = useState<"CLOCK_IN" | "CLOCK_OUT" | null>(null);
  /** ใบยืนยันการกดที่ไม่ผ่าน (เซิร์ฟเวอร์เซ็น) — หลักฐานว่ากดลงเวลาจริง แนบไปกับ "แจ้งไอที" (checkin-issue-report.tsx) */
  // เก็บในเครื่องด้วย — รีเฟรช/ปิด LINE แล้วเปิดใหม่หลักฐานไม่หาย (ใบเซ็นไว้แล้ว แก้ในเครื่องก็ตรวจไม่ผ่าน
  // เซิร์ฟเวอร์ไม่รับใบเกิน 3 วันเอง)
  const [attemptProofs, setAttemptProofs] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PROOFS_KEY) ?? "[]") as unknown;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- อ่านค่าที่เก็บไว้หลัง mount (server ไม่มี localStorage)
      if (Array.isArray(saved)) setAttemptProofs(saved.filter((p): p is string => typeof p === "string").slice(-5));
    } catch {
      // เครื่องปิดที่เก็บข้อมูล — ใช้ได้เฉพาะรอบนี้
    }
  }, []);
  const rememberProof = useCallback((proof: string) => {
    setAttemptProofs((prev) => {
      const next = [...prev, proof].slice(-5);
      try {
        localStorage.setItem(PROOFS_KEY, JSON.stringify(next));
      } catch {
        // เก็บไม่ได้ก็ยังอยู่ในหน้านี้
      }
      return next;
    });
  }, []);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), ARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  /** เพิ่งบันทึกสำเร็จ — ปุ่มโชว์ยืนยันค้างไว้ SAVED_MS (ดูด้านบน) */
  const [justSaved, setJustSaved] = useState<{ intent: "CLOCK_IN" | "CLOCK_OUT"; at: string } | null>(null);
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(null), SAVED_MS);
    return () => clearTimeout(timer);
  }, [justSaved]);

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/m/today", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as TodayData & {
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setNoEmployment(payload.code === "NO_EMPLOYMENT");
        setLoadError(lang === "th" ? (payload.error ?? t("loadFailed")) : t("loadFailed"));
        // ถูกบังคับ 2 ชั้นแต่ยังไม่เปิด: บอกทางไปตั้งค่า ไม่พาไปเอง (หน้าเว็บหลักอาจเปิดในแอป LINE ไม่ขึ้น — ดู proxy.ts)
        if (payload.code === TWO_FACTOR_REQUIRED_CODE && lang !== "th") setLoadError("Turn on 2-step verification first. Open SmartBoss in a browser, then My account › Security");
        return;
      }
      setData(payload);
      setLoadError(null);
      setNoEmployment(false);
    } catch {
      setLoadError(t("noInternet"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ภาษาเปลี่ยน = โหลดหน้าใหม่ทั้งหน้าอยู่แล้ว
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const submit = useCallback(
    async (intent: "CLOCK_IN" | "CLOCK_OUT", photo?: File) => {
      setMessage(null);
      setState("locating");

      // ไม่ได้พิกัดก็ยังส่งไป — เซิร์ฟเวอร์เป็นคนตัดสิน (api/m/checkin gpsGate: ไม่มีพิกัด/นอกเขต = ลงไม่ได้
      // พร้อมเหตุผล) หน้าจอไม่ตัดสินเอง · ถ้าโดนปฏิเสธสิทธิ์ตำแหน่ง ต่อท้ายข้อความด้วยวิธีเปิด
      const { position, denied } = await getPosition();
      const help = denied ? ` — ${lang === "th" ? locationHelp() : t("locationOff")}` : "";

      setState("sending");
      try {
        const body: Record<string, unknown> = {
          intent,
          latitude: position?.coords.latitude ?? null,
          longitude: position?.coords.longitude ?? null,
          accuracyM: position?.coords.accuracy ?? null,
        };
        if (photo) {
          try {
            body.photoBase64 = await compressPhoto(photo);
            body.photoContentType = "image/jpeg";
          } catch {
            setMessage({ tone: "bad", text: t("photoFailed") });
            return;
          }
        }

        const response = await fetch("/api/m/checkin", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          code?: string;
          error?: string;
          decision?: string;
          riskFlags?: string[];
          distanceM?: number | null;
          capturedAt?: string;
          attemptProof?: string;
        };
        // เก็บ 5 ใบล่าสุด
        const proof = payload.attemptProof;
        if (proof) rememberProof(proof);

        if (payload.code === "PHOTO_REQUIRED") {
          setPendingIntent(intent);
          setNeedsPhoto(true);
          setMessage({ tone: "warn", text: t("photoRequired") });
          return;
        }
        setNeedsPhoto(false);

        // เพิ่งเข้างานแล้วกดออก = กดซ้ำ — เซิร์ฟเวอร์ไม่บันทึก (api/m/checkin justClockedIn) บอกว่าเข้างานติดแล้ว
        if (payload.code === "JUST_CLOCKED_IN") {
          setMessage({ tone: "ok", text: lang === "th" ? (payload.error ?? t("justClockedIn")) : t("justClockedIn") });
          await reload();
          return;
        }

        if (!response.ok) {
          // ข้อความจากระบบเป็นภาษาไทย — ภาษาอื่นขึ้นข้อความของภาษานั้นก่อน แล้ววงเล็บเหตุผลจากระบบต่อท้าย
          setMessage({
            tone: "bad",
            text: (lang === "th" ? (payload.error ?? t("clockFailed")) : `${t("clockFailed")}${payload.error ? ` (${payload.error})` : ""}`) + help,
          });
          return;
        }

        const flags = (payload.riskFlags ?? []).map((f) => tx.label(checkinFlagLabel(f)));
        const distance =
          typeof payload.distanceM === "number"
            ? t("distance", { m: Math.round(payload.distanceM) })
            : "";

        // แถบล่าง (ปุ่มลงเวลาตรงกลาง) อยู่บนจอเดียวกัน — บอกให้อ่านสถานะใหม่
        window.dispatchEvent(new Event(CLOCK_CHANGED_EVENT));

        if (payload.decision === "ACCEPTED" || payload.decision === "ACCEPTED_WITH_WARNING" || payload.decision === "PENDING_REVIEW") {
          setJustSaved({ intent, at: payload.capturedAt ?? new Date().toISOString() });
        }

        // มีข้อสังเกตก็นับเวลาแล้ว (HR ไปถามเองถ้าแปลก ดูหน้า "ลงเวลาผิดปกติ") — พนักงานเห็นว่าบันทึกสำเร็จ
        if (payload.decision === "ACCEPTED" || payload.decision === "ACCEPTED_WITH_WARNING") {
          setMessage({ tone: "ok", text: `${t("saved", { what: intentLabel(t, intent) })}${help}` });
        } else if (payload.decision === "PENDING_REVIEW") {
          setMessage({
            tone: "warn",
            text: `${t("pendingReview")}: ${flags.join(" · ")}${distance}${help}`,
          });
        } else {
          setMessage({
            tone: "bad",
            text: `${t("rejected")}: ${flags.join(" · ")}${distance}${help}`,
          });
        }

        await reload();
      } catch {
        setMessage({ tone: "bad", text: t("sendFailed") });
      } finally {
        setState("idle");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t/lang คงที่ตลอดหน้า (เปลี่ยนภาษา = โหลดใหม่)
    [reload, rememberProof],
  );

  const events = data?.events ?? [];
  // เข้าแล้วยังไม่ออก = ปุ่มถัดไปควรเป็น "ออกงาน" — เดาให้ถูกตั้งแต่แรก
  // ดีกว่าให้พนักงานต้องเลือกเองทุกครั้งแล้วมีโอกาสกดผิด
  // นับสแกนนิ้ว (AUTO) และกะข้ามคืนด้วย — ดู modules/hr/lib/clock-state.ts
  // เวลาเข้า/ออกที่โชว์ตัวใหญ่ = เข้าครั้งแรก / ออกครั้งล่าสุด (ทุกครั้งอยู่ในรายการด้านล่าง)
  const { open, firstIn, lastOut } = clockState(events, data?.carriedIn ?? null);
  const nextIntent: "CLOCK_IN" | "CLOCK_OUT" = open ? "CLOCK_OUT" : "CLOCK_IN";
  const busy = state !== "idle" || noEmployment;
  const isDesktop = useIsDesktop();
  // ลงออกของวันนี้เรียบร้อยแล้ว: บอกว่าออกแล้วเป็นหลัก เข้าอีกครั้งเป็นปุ่มรอง (ยังกด 2 ครั้งเหมือนเดิม)
  // ไม่นับกะดึกที่เข้าไว้เมื่อวาน — เช้าออกแล้ว เย็นเข้ากะใหม่ ต้องเป็นปุ่มใหญ่ปกติ
  const finished = !open && !!lastOut && !!firstIn && firstIn !== data?.carriedIn && !noEmployment;
  const showFinished = finished && !justSaved && state === "idle";

  // ปุ่มลงเวลา (หรือปุ่มถ่ายรูป) — ตำแหน่งขึ้นกับ buttonFirst
  const clockAction = isDesktop !== false ? null : needsPhoto && state === "idle" ? (
      // แตะปุ่มนี้ = เปิดกล้องจากการแตะโดยตรง (iPhone ยอม) แล้วส่งรูปพร้อมลงเวลาทั้งก้อน
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => photoInput.current?.click()}
          className="h-32 w-full rounded-2xl bg-(--app) text-2xl font-bold text-white"
        >
          📷 {t("takePhotoFor", { what: intentLabel(t, pendingIntent) })}
        </button>
        <button
          type="button"
          onClick={() => {
            setNeedsPhoto(false);
            setMessage(null);
          }}
          className="min-h-11 text-sm text-(--ink-soft) underline"
        >
          {t("cancel")}
        </button>
      </div>
    ) : (
      <div className="flex flex-col gap-3">
      {showFinished && (
        <p data-testid="clocked-out" className="m-0 rounded-2xl border border-(--line) bg-(--bg-soft) px-3 py-4 text-center text-2xl font-bold">
          ✓ {t("doneAt", { what: t("clockOut"), time: timeOf(lastOut.capturedAt) })}
        </p>
      )}
      <button
        type="button"
        data-tour="clock-btn"
        disabled={busy}
        onClick={() => {
          // เพิ่งบันทึกสำเร็จ — แตะรัว ๆ ช่วงนี้ไม่นับ (SAVED_MS)
          if (justSaved) return;
          // แตะแรก = เตรียม · แตะที่สอง (ภายใน ARM_MS) = ลงเวลาจริง
          if (armed !== nextIntent) {
            setArmed(nextIntent);
            return;
          }
          setArmed(null);
          void submit(nextIntent);
        }}
        // ปุ่มใหญ่ + บอกบนปุ่มเลยว่าต้องกด 2 ครั้ง และตอนนี้กดไปแล้วกี่ครั้ง ("ทำปุ่มใหญ่ๆ และบอกด้วยว่ากด 2 ที คนใช้จะได้ไม่งง")
        className={`relative flex w-full touch-manipulation select-none flex-col items-center justify-center overflow-hidden font-bold transition-colors disabled:opacity-60 ${
          showFinished && armed !== nextIntent
            ? "min-h-14 gap-0.5 rounded-2xl border-2 border-(--app) bg-(--bg) py-2 text-(--app-strong)"
            : `h-44 gap-2 rounded-3xl text-white ${armed === nextIntent && !busy ? "bg-(--app-strong) ring-4 ring-(--app)/30" : "bg-(--app)"}`
        }`}
      >
        {noEmployment ? (
          <span className="text-2xl">{t("cannotClock")}</span>
        ) : state === "locating" ? (
          <span className="text-2xl">{t("locating")}</span>
        ) : state === "sending" ? (
          <span className="text-2xl">{t("saving")}</span>
        ) : justSaved ? (
          <>
            <span className="px-3 text-center text-3xl leading-tight">✓ {t("doneAt", { what: intentLabel(t, justSaved.intent), time: timeOf(justSaved.at) })}</span>
            <span className="rounded-full bg-white/20 px-3 py-0.5 text-base font-medium">{t("noNeedAgain")}</span>
          </>
        ) : showFinished && armed !== nextIntent ? (
          <>
            <span className="text-lg">{t("clockInAgain")}</span>
            <span className="text-sm font-medium text-(--ink-soft)">{t("tapTwice", { what: intentLabel(t, nextIntent) })}</span>
          </>
        ) : (
          <>
            <TapSteps done={armed === nextIntent ? 1 : 0} />
            {armed === nextIntent ? (
              <>
                <span className="text-3xl">{t("tapAgain")}</span>
                <span className="text-base font-medium">{t("toConfirm", { what: intentLabel(t, nextIntent) })}</span>
                {/* แถบนับถอยหลัง — หมดแล้วปุ่มกลับเป็นแบบเดิม (ARM_MS) */}
                <span
                  key={armed}
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 h-1.5 origin-left bg-white/60 motion-reduce:hidden"
                  style={{ animation: `sb-arm-drain ${ARM_MS}ms linear forwards` }}
                />
              </>
            ) : (
              <>
                <span className="text-4xl">{intentLabel(t, nextIntent)}</span>
                <span className="rounded-full bg-white/20 px-3 py-0.5 text-base font-medium">{t("tapTwice", { what: intentLabel(t, nextIntent) })}</span>
              </>
            )}
          </>
        )}
      </button>
      </div>
    );

  const timesBlock = (
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: t("clockIn"), event: firstIn },
          { label: t("clockOut"), event: lastOut },
        ].map(({ label, event }) => (
          <div key={label} className="rounded-2xl border border-(--line) bg-(--bg-soft) p-3 text-center">
            <p className="text-xs text-(--ink-soft)">{label}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums">{event ? timeOf(event.capturedAt) : "--:--"}</p>
            {event && event === data?.carriedIn && <p className="mt-0.5 text-xs text-(--ink-soft)">{t("yesterday")}</p>}
            {event && event.lateMinutes > 0 && (
              <p className="mt-0.5 text-xs text-(--tone-warn)">{t("lateMin", { n: event.lateMinutes })}</p>
            )}
          </div>
        ))}
      </div>
  );
  const shiftBlock =isDesktop === false && !noEmployment && (
        <ShiftClock shift={data?.shift ?? null} open={open} overnight={!!data?.carriedIn && open} finished={finished} />
      );
  const messageBlock =message && (
        <p
          role={message.tone === "bad" ? "alert" : "status"}
          className="rounded-(--radius) p-3 text-sm"
          style={{
            color:
              message.tone === "ok"
                ? "var(--tone-ok)"
                : message.tone === "warn"
                  ? "var(--tone-warn)"
                  : "var(--danger)",
            backgroundColor: "var(--bg-soft)",
          }}
        >
          {message.text}
        </p>
      );
  const errorBlock =loadError && (
        <p
          className={`rounded-(--radius) p-3 text-sm ${
            noEmployment ? "bg-(--bg-soft) text-(--tone-warn)" : "text-(--danger)"
          }`}
        >
          {errorText(loadError)}
        </p>
      );

  return (
    <div className="flex flex-1 flex-col gap-5 p-5 pt-8">
      <div>
        <p className="text-sm text-(--ink-soft)">{t("hello")}</p>
        <h1 className="text-xl font-bold">{data?.displayName ?? userName}</h1>
      </div>

      {showFriendHint && (
        <p className="rounded-(--radius) bg-(--bg-soft) p-3 text-xs text-(--ink-soft)">{tx.raw("k496")}</p>
      )}

      {/* คอมพิวเตอร์: QR ไปลงเวลาบนมือถือแทนแผนที่ + ปุ่ม (คอมไม่มี GPS ลงไม่ผ่านอยู่แล้ว)
          ยังไม่รู้ว่าเครื่องอะไร (null) = ยังไม่โชว์ทั้งสองแบบ กันกระพริบ */}
      {isDesktop && <DesktopQr />}

      {/* ดูก่อนกดว่าอยู่ในระยะไหม — ไม่ได้บังคับ แค่ให้เห็นก่อนเสียเวลากดแล้วไม่ผ่าน
          ครอบด้วย boundary เพราะแผนที่พังต้องไม่ลากปุ่มลงเวลาตายไปด้วย */}
      {isDesktop === false && (
        <MapBoundary>
          <CheckinMap />
        </MapBoundary>
      )}

      {/* หน้า /hr/clock: ผลการกดต้องขึ้นติดปุ่ม ไม่งั้นข้อความ "นอกเขต/ไม่ผ่าน" อยู่ใต้แถบเมนูล่าง */}
      {buttonFirst && (
        <>
          {clockAction}
          {messageBlock}
          {errorBlock}
          {shiftBlock}
          {timesBlock}
        </>
      )}

      {!buttonFirst && timesBlock}

      {!buttonFirst && shiftBlock}

      {/* คนงาน (บทบาท WORKER) เห็นสรุปเดือนของตัวเอง — คนอื่นไม่ขึ้นอะไร */}
      {showMyMonth && <MyMonthCard />}

      {!buttonFirst && clockAction}

      {/* กล้องเปิดเมื่อ *นโยบายบริษัท* สั่งเท่านั้น ไม่ได้ขอรูปทุกครั้ง */}
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        capture="user"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void submit(pendingIntent, file);
        }}
      />

      {!buttonFirst && messageBlock}

      {isDesktop === false && (
        <CheckinIssueReport
          proofs={attemptProofs}
          lastMessage={message && message.tone !== "ok" ? message.text : loadError}
        />
      )}

      {!buttonFirst && errorBlock}

      <div>
        <h2 className="mb-2 text-sm font-semibold text-(--ink-soft)">{t("todayLog")}</h2>
        {events.length === 0 ? (
          <p className="text-sm text-(--ink-soft)">{t("noLogYet")}</p>
        ) : (
          <ul className="divide-y divide-(--line) rounded-(--radius) border border-(--line)">
            {events.map((event) => (
              <li key={event.id} className="flex items-center justify-between p-3">
                <span className="text-sm">{intentLabel(t, event.intent)}</span>
                <span className="flex items-center gap-2">
                  {event.lateMinutes > 0 && (
                    <span className="text-xs text-(--tone-warn)">{t("lateMin", { n: event.lateMinutes })}</span>
                  )}
                  <span className="text-base font-semibold tabular-nums">
                    {timeOf(event.capturedAt)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

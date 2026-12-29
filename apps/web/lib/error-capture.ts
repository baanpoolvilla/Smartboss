/**
 * จับ error ฝั่งเซิร์ฟเวอร์ 2 ทาง: ที่หลุดจนคำขอพัง (onRequestError) และที่โค้ดดักไว้แล้ว console.error
 * ทางหลังคือส่วนใหญ่ของระบบ จึงดักที่ console.error จุดเดียว ไม่ต้องแก้ทีละไฟล์ · log ลง journal ยังออกเหมือนเดิม
 */
import { deviceName, recordError, whoFromCookie, type ErrorEntry } from "./error-log";
import { currentPage, PAGE_HEADER } from "./current-page";
import { INTERNAL_HEADER, internalKey } from "./data-api/internal";

const seen = new WeakSet<object>();

/** true = เคยบันทึก error ตัวนี้แล้ว (Next พ่น console.error ตัวเดียวกับที่เข้า onRequestError) */
function already(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if (seen.has(error)) return true;
  seen.add(error);
  return false;
}

const text = (value: unknown) => (value instanceof Error ? value.message : typeof value === "string" ? value : "");

/**
 * หน้าที่ผู้ใช้อยู่จริง — คำขอไป API กลางใช้ header ที่หน้าเว็บแนบมา (เชื่อเฉพาะคำขอที่มีรหัสภายใน)
 * API อื่นและ server action ใช้ referer
 */
function pageOf(route: string, header: (key: string) => string): string {
  const forwarded = header(INTERNAL_HEADER) === internalKey() ? header(PAGE_HEADER) : "";
  if (forwarded) return forwarded;
  return route && !route.startsWith("/api/") ? route : header("referer") || route;
}

export async function recordRequestError(
  error: unknown,
  request: { path: string; headers: Record<string, string | string[] | undefined> },
): Promise<void> {
  if (already(error)) return;
  const e = error instanceof Error ? error : new Error(String(error));
  const digest = (e as { digest?: unknown }).digest;
  const header = (key: string) => String(request.headers[key] ?? "");
  await recordError({
    source: "server",
    ...(await whoFromCookie(header("cookie"))),
    page: pageOf(request.path, header),
    name: e.name,
    message: e.message,
    stack: e.stack,
    ref: digest ? String(digest) : null,
    device: deviceName(header("user-agent")),
  });
}

/** console.error ที่นับเป็นข้อผิดพลาด: มี Error แนบมา หรือขึ้นต้นด้วยป้าย [ส่วนของระบบ] */
export function fromConsole(args: unknown[]): { name: string; message: string; stack?: string; ref: string | null; error?: Error } | null {
  const error = args.find((a): a is Error => a instanceof Error);
  const first = typeof args[0] === "string" ? args[0] : "";
  if (!error && !first.startsWith("[")) return null;
  if (/^\[(perf|error-log)\]/.test(first)) return null;
  const label = args.filter((a) => typeof a === "string").join(" ");
  const tag = /^\s*(\[[^\]]+\])/.exec(first)?.[1] ?? "";
  return {
    name: error?.name ?? "",
    message: error ? `${tag} ${error.message}`.trim() : args.map(text).filter(Boolean).join(" "),
    stack: error?.stack,
    ref: /ref=([0-9a-f]{6})/.exec(label)?.[1] ?? null,
    error,
  };
}

/**
 * บันทึกโดยอ่านว่าเป็นใคร/หน้าไหนจากคำขอที่กำลังทำอยู่ · ต้องเรียกแบบ synchronous ในคำขอนั้น
 * นอกคำขอ (งานเบื้องหลัง) จะบันทึกแบบไม่ระบุบริษัท · error = ตัว Error ที่จะถูกโยนต่อ กันนับซ้ำ
 */
export function recordInRequest(entry: Omit<ErrorEntry, "orgId" | "userId" | "page" | "device">, error?: unknown): void {
  if (error !== undefined && already(error)) return;
  const incoming = import("next/headers").then((m) => m.headers()).catch(() => null);
  // referer คือหน้าก่อนหน้า ไม่ใช่หน้าที่กำลังเปิด — ถาม Next ว่ากำลังทำ route ไหน
  void Promise.all([incoming, currentPage()]).then(async ([h, route]) => {
    const page = pageOf(route, (key) => h?.get(key) ?? "");
    const who = h ? await whoFromCookie(h.get("cookie") ?? "") : { orgId: null, userId: null };
    await recordError({ ...entry, ...who, page, device: h ? deviceName(h.get("user-agent") ?? "") : "" });
  });
}

export function captureConsoleErrors(): void {
  (globalThis as { __sbRecordError?: typeof recordInRequest }).__sbRecordError = recordInRequest;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    try {
      const found = fromConsole(args);
      if (!found || already(found.error)) return;
      // Next พ่น error ที่ทำให้หน้าพังออก console ก่อนเรียก onRequestError — มี digest = หน้า/ปุ่มพังจริง
      const digest = (found.error as { digest?: unknown } | undefined)?.digest;
      recordInRequest({ source: digest ? "server" : "caught", name: found.name, message: found.message, stack: found.stack, ref: digest ? String(digest) : found.ref });
    } catch {
      // ตัวดักพังต้องไม่ทำให้ console.error พังตาม
    }
  };
}

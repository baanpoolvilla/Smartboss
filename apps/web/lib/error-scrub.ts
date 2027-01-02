/**
 * ทำข้อความ error ให้เก็บได้อย่างปลอดภัย และแปลเป็นสาเหตุภาษาคน — ฟังก์ชันล้วน ใช้ได้ทั้งตอนบันทึกและตอนแสดง
 * ตัดสิ่งที่อาจเป็นข้อมูลลูกค้าหรือรหัสลับออกก่อนลงฐานเสมอ
 */

export function scrubText(text: string, max = 500): string {
  return text
    .replace(/(postgres(?:ql)?|redis|https?):\/\/[^\s/"']*:[^\s@"']*@/gi, "$1://[secret]@")
    .replace(/eyJ[\w-]{8,}\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(/(bearer\s+)[\w.~+/=-]+/gi, "$1[secret]")
    .replace(/((?:password|passwd|secret|token|api[_-]?key|authorization|cookie|code|otp)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, "$1[secret]")
    // โดเมนต้องจบด้วยตัวอักษร — path ของ pnpm (client@5.22.0_…) ไม่ใช่อีเมล
    .replace(/[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\w.+])/gi, "[email]")
    // "Key (email)=(x) already exists" — ค่าในวงเล็บหลังเป็นข้อมูลจริง
    .replace(/=\([^)]*\)/g, "=(…)")
    .replace(/([?&][\w-]+=)[^&\s"']+/g, "$1…")
    // เบอร์โทร เลขบัตร เลขบัญชี (มีหรือไม่มีขีด)
    .replace(/\b\d(?:[\s-]?\d){8,}\b/g, "[number]")
    .slice(0, max);
}

/** ข้อความของ Prisma พ่น argument ของคำสั่งมาทั้งก้อน — เก็บแค่บรรทัดสุดท้ายที่บอกสาเหตุ */
export function safeMessage(name: string, message: string): string {
  let text = message.trim();
  if (name.startsWith("Prisma") || text.includes("invocation")) {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const where = /`([\w.$]+)\(\)`/.exec(text)?.[1];
    text = [where ? `${where}:` : "", lines[lines.length - 1] ?? ""].join(" ").trim();
  }
  return scrubText(text || "(ไม่มีข้อความ)");
}

/** เก็บเฉพาะบรรทัดที่บอกตำแหน่งในโค้ด — ไม่เอาข้อความบนหัว stack */
export function safeStack(stack: string | undefined): string {
  return scrubText(
    (stack ?? "")
      .split("\n")
      .filter((l) => /^\s*at\s|@.*:\d+:\d+/.test(l))
      .slice(0, 12)
      .join("\n"),
    2000,
  );
}

/** เอาเฉพาะ path — query อาจมีคำค้นหรือโทเคน · ส่วนที่เป็นโทเคนในลิงก์สาธารณะถูกซ่อน */
export function safePage(url: string | undefined): string {
  if (!url) return "";
  let path = url;
  try {
    path = new URL(url, "http://x").pathname;
  } catch {
    path = url.split(/[?#]/)[0]!;
  }
  return path.replace(/^\/(join|s|u|i)\/[^/]+/, "/$1/…").slice(0, 200);
}

/** ชื่อไฟล์ route ของ Next ("/(shell)/hr/page") → path ที่คนรู้จัก ("/hr") */
export function routePath(route: string): string {
  return route.replace(/\/(page|route)$/, "").replace(/\/\([^/]*\)/g, "").replace(/\/@[^/]+/g, "") || "/";
}

/** ข้อผิดพลาดที่ไม่ใช่ปัญหา: การเด้งหน้า ไม่พบหน้า คนปิดหน้ากลางคัน แท็บค้างหลังอัปเดตระบบ และของส่วนขยายเบราว์เซอร์ */
export function isNoise(name: string, message: string, digest = "", stack = ""): boolean {
  return (
    /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT)/.test(digest) ||
    /AbortError|ChunkLoadError/.test(name) ||
    // API กลางตอบ 500 — ฝั่ง API บันทึกสาเหตุจริงไว้แล้ว อันนี้เป็นเงาของเรื่องเดียวกัน (timeout ยังบันทึก)
    /^(\[[^\]]+\] )?data-api [\w.-]+: 500\b/.test(message) ||
    /NEXT_REDIRECT|NEXT_NOT_FOUND|Dynamic server usage|Loading chunk|dynamically imported module|Importing a module script failed|Failed to find Server Action|Server Components render|Minified React error #441|ResizeObserver loop|^aborted$|The operation was aborted|Script error\.?$/i.test(message) ||
    /(chrome|moz|safari-web)-extension:\/\//.test(stack)
  );
}

export type ErrorCause = "database" | "hr" | "network" | "file" | "outdated" | "code" | "other";

export function errorCause(name: string, message: string): ErrorCause {
  const s = `${name} ${message}`;
  if (/Workforce|ระบบบุคคล/i.test(s)) return "hr";
  if (/(Entity|Payload|Content) Too Large|Body exceeded|ไฟล์ใหญ่เกิน/i.test(s)) return "file";
  if (/Prisma|database|relation .* does not exist|column .* does not exist|deadlock|connection pool|P\d{4}/i.test(s)) return "database";
  if (/ENOENT|EACCES|ENOSPC|storage|NoSuchKey/i.test(s)) return "file";
  if (/fetch failed|Failed to fetch|NetworkError|ECONN|ETIMEDOUT|timeout|Load failed/i.test(s)) return "network";
  if (/TypeError|ReferenceError|RangeError|SyntaxError|is not a function|undefined|null/i.test(s)) return "code";
  return "other";
}

export const CAUSE_TEXT: Record<ErrorCause, [string, string]> = {
  database: ["ฐานข้อมูลทำรายการไม่ได้", "The database refused the operation"],
  hr: ["ระบบบุคคลตอบไม่ได้หรือตอบผิดพลาด", "The HR service failed"],
  network: ["เชื่อมต่อไม่ได้ (เน็ตผู้ใช้ หรือบริการปลายทาง)", "Connection failed (user's network or a remote service)"],
  file: ["อ่านหรือเก็บไฟล์ไม่ได้", "A file could not be read or saved"],
  outdated: ["หน้าที่เปิดค้างเป็นรุ่นเก่า", "The open page was an old version"],
  code: ["โปรแกรมทำงานผิด (ต้องแก้โค้ด)", "A bug in the program"],
  other: ["ยังบอกสาเหตุไม่ได้ ดูรายละเอียด", "Cause unclear, see details"],
};

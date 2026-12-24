import { promises as dns } from "node:dns";
import net from "node:net";

/**
 * กันเซิร์ฟเวอร์ถูกหลอกให้ต่อที่อยู่ภายใน (SSRF) — ทุก URL ที่ผู้ใช้ใส่เองต้องผ่านไฟล์นี้ก่อนถูกเรียก:
 * ลิงก์ปฏิทิน .ics · Webhook ของ n8n · ปลายทาง Web Push
 *
 * Known gap: this checks DNS just before the fetch, not at connect time, so
 * a malicious DNS server could still rebind the hostname to a private IP
 * in between (TOCTOU). Closing that fully needs a client that connects to the
 * exact IP it validated, which global `fetch` doesn't expose.
 */

/** ที่อยู่ใช้ไม่ได้แน่นอน (ต่างจากแปลงชื่อโดเมนไม่สำเร็จ ซึ่งอาจแค่เน็ตสะดุด) */
export class BlockedAddressError extends Error {}

const BLOCKED = "ไม่อนุญาตให้เชื่อมต่อที่อยู่ภายในเครือข่าย";

export async function assertPublicHttpsUrl(rawUrl: string): Promise<void> {
  await assertPublicUrl(rawUrl);
}

export async function assertPublicUrl(rawUrl: string, { allowHttp = false }: { allowHttp?: boolean } = {}): Promise<void> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    throw new BlockedAddressError("ต้องเป็นลิงก์ https://");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, ""); // IPv6 ใน URL มีวงเล็บครอบ
  const ipFamily = net.isIP(hostname);
  if (ipFamily) {
    if (isPrivateOrReserved(hostname, ipFamily)) throw new BlockedAddressError(BLOCKED);
    return;
  }

  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error("แปลงชื่อโดเมนไม่สำเร็จ");
  }
  if (records.length === 0) {
    throw new Error("แปลงชื่อโดเมนไม่สำเร็จ");
  }
  for (const record of records) {
    if (isPrivateOrReserved(record.address, record.family)) throw new BlockedAddressError(BLOCKED);
  }
}

const MAX_REDIRECTS = 5;

/** fetch ที่ตรวจปลายทางทุกทอด — redirect ไปที่อยู่ภายในก็ถูกปฏิเสธ (fetch ปกติตามไปเองโดยไม่ตรวจ) */
export async function fetchPublicUrl(
  rawUrl: string,
  init: Omit<RequestInit, "redirect"> = {},
  options: { allowHttp?: boolean } = {}
): Promise<Response> {
  let url = rawUrl;
  let request: RequestInit = init;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(url, options);
    const res = await fetch(url, { ...request, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 && res.status !== 304 ? res.headers.get("location") : null;
    if (!location) return res;
    await res.body?.cancel().catch(() => undefined);
    // กติกาเดียวกับ fetch: 303 (และ 301/302 ของ POST) เปลี่ยนเป็น GET ไม่มี body · 307/308 ส่งแบบเดิม
    const method = (request.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD" && (res.status === 303 || (method === "POST" && res.status <= 302))) {
      request = { ...request, method: "GET", body: undefined };
    }
    url = new URL(location, url).toString();
  }
  throw new Error("ลิงก์ส่งต่อหลายทอดเกินไป");
}

const ICS_TIMEOUT_MS = 30_000;
const ICS_MAX_BYTES = 20 * 1024 * 1024;

/** โหลดไฟล์ปฏิทินเป็นข้อความ — จำกัดเวลาและขนาด */
export async function fetchPublicText(url: string): Promise<string> {
  const res = await fetchPublicUrl(url, { signal: AbortSignal.timeout(ICS_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!res.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > ICS_MAX_BYTES) throw new Error("ไฟล์ปฏิทินใหญ่เกินไป");
    chunks.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(chunks)); // ตัด BOM เหมือน Response.text()
}

function isPrivateOrReserved(address: string, family: number): boolean {
  return family === 4 ? isPrivateIPv4(address) : isPrivateIPv6(address);
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
  // เช็ค parts.length !== 4 ไปแล้วบรรทัดบน — ยืนยันชนิดให้ TS ตามทัน
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0) return true; // "this network"
  if (a === 10) return true; // RFC1918
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking (RFC2544)
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT (RFC6598)
  if (a >= 224) return true; // multicast/reserved/broadcast
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase().split("%")[0]!;
  // "::", "::1", "::ffff:a.b.c.d", "::a.b.c.d" — ไม่มีที่อยู่สาธารณะจริงในช่วงนี้ ยกเว้น IPv4 ที่ฝังมา
  if (lower.startsWith("::")) {
    const v4 = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
    return v4 ? isPrivateIPv4(v4) : true;
  }
  if (/^64:ff9b:/.test(lower)) return true; // NAT64 — ฝัง IPv4 ภายในได้
  if (/^fe[89a-f]/.test(lower)) return true; // link-local fe80::/10 + site-local fec0::/10
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique local fc00::/7
  if (lower.startsWith("ff")) return true; // multicast
  return false;
}

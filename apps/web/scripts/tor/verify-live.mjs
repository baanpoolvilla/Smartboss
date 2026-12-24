#!/usr/bin/env node
// ตรวจเว็บจริงหลังดีพอยตาม TOR — อ่านอย่างเดียว (GET เท่านั้น ทีละคำขอ) ไม่เขียนข้อมูล ไม่เรียก cron/sweep/ลบ
//
//   SB_COOKIE='sb_access=...' node apps/web/scripts/tor/verify-live.mjs https://app.example.com
//
// SB_COOKIE = คุกกี้ sb_access ของบัญชีที่ "สังกัดบริษัท" (ผู้ดูแลแพลตฟอร์มที่ไม่มีบริษัทใช้ไม่ได้) · อายุ 15 นาที คัดมาแล้วรันเลย
// ส่งเฉพาะ sb_access ไม่ส่ง sb_refresh (ส่งแล้วระบบจะหมุนใบใหม่ เครื่องที่ใช้อยู่หลุด) · ไม่พิมพ์และไม่เก็บคุกกี้
// ปรับได้: REQUESTS=60 (สูงสุด 60 ต่อเส้น) PAUSE_MS=150 · จบด้วย 0 = ผ่าน, 1 = มีข้อไม่ผ่าน, 2 = ตรวจไม่ได้
import tls from "node:tls";

const LIMIT_MS = 300;
const FEED = "/api/report-task/store/report-feed";
const quit = (text) => {
  console.error(text);
  process.exit(2);
};
/** หยุดกลางทางหลังเริ่มต่อเน็ตแล้ว — ไม่เรียก process.exit ตรง ๆ (Windows ล้มถ้ายังมีการเชื่อมต่อค้าง) */
class Stop extends Error {}
const stop = (text) => {
  throw new Stop(text);
};
const int = (value, fallback, min, max) => {
  const n = Math.floor(Number(value ?? fallback));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

let base;
try {
  base = new URL(process.argv[2]);
} catch {
  quit("ใช้: SB_COOKIE='sb_access=...' node verify-live.mjs https://<โดเมนเว็บ>");
}
const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
if (base.protocol !== "https:" && !(local && base.protocol === "http:")) quit("ต้องเป็น https (http ใช้ได้เฉพาะ localhost) — กันคุกกี้หลุดระหว่างทาง");

const raw = (process.env.SB_COOKIE ?? "").trim();
const token = raw.includes("=") ? raw.split(";").map((c) => c.trim()).find((c) => c.startsWith("sb_access="))?.slice("sb_access=".length) : raw;
if (!token || !/^[\w.-]+$/.test(token)) quit("ตั้ง SB_COOKIE เป็นคุกกี้ sb_access ก่อน (ไม่พบ หรือมีตัวอักษรแปลก)");

const REQUESTS = int(process.env.REQUESTS, 60, 1, 60);
const PAUSE = int(process.env.PAUSE_MS, 150, 0, 5000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const line = (row, state, text) => {
  if (state === "ไม่ผ่าน") failed++;
  console.log(`[${state}] แถว ${row} · ${text}`);
};

async function get(path, auth) {
  const start = performance.now();
  try {
    const res = await fetch(new URL(path, base.origin), {
      method: "GET",
      redirect: "manual",
      headers: auth ? { cookie: `sb_access=${token}` } : {},
      signal: AbortSignal.timeout(20_000),
    });
    const body = await res.text();
    return { status: res.status, headers: res.headers, body, ms: performance.now() - start };
  } catch (error) {
    // ไม่พิมพ์ข้อความ error ตรง ๆ — บางแบบมีค่า header ติดมาด้วย
    return { status: 0, headers: new Headers(), body: "", ms: performance.now() - start, error: error?.cause?.code ?? error?.name ?? "error" };
  }
}

/** คำขอแบบล็อกอิน — บัตรหมดอายุ/ไม่มีบริษัท ไม่ใช่เรื่องความเร็ว หยุดบอกเหตุผลเลย */
async function getAuthed(path) {
  const r = await get(path, true);
  if (r.status === 401) stop("คุกกี้หมดอายุหรือใช้ไม่ได้ (401) — คัด sb_access ใหม่แล้วรันอีกครั้ง");
  if (r.status >= 300 && r.status < 400) stop(`${path} ถูกพาไปหน้าอื่น (${r.status}) — ใช้บัญชีที่สังกัดบริษัท`);
  return r;
}

/** next = คำขอถัดไป (คืน null = รอบนี้ไม่นับ เช่น มีคนแก้ฟีดระหว่างวัด) */
async function measure(label, next) {
  const times = [];
  const bad = {};
  for (let i = 0; i < REQUESTS; i++) {
    const r = await next();
    if (r) {
      if (r.status === 200) times.push(r.ms);
      else bad[r.error ?? r.status] = (bad[r.error ?? r.status] ?? 0) + 1;
    }
    await sleep(PAUSE);
  }
  times.sort((a, b) => a - b);
  const at = (p) => Math.round(times[Math.max(0, Math.ceil(times.length * p) - 1)]);
  const problems = Object.keys(bad).length ? ` · ตอบผิดปกติ ${JSON.stringify(bad)}` : "";
  if (!times.length) return line("159", "ไม่ผ่าน", `${label} ไม่ได้คำตอบที่ใช้ได้${problems}`);
  const ok = !problems && at(0.95) <= LIMIT_MS;
  line("159", ok ? "ผ่าน" : "ไม่ผ่าน", `${label} p50 ${at(0.5)} · p95 ${at(0.95)} ms (เกณฑ์ ≤ ${LIMIT_MS}) · ${times.length} คำขอ${problems}`);
}

const tlsAccepts = (version) =>
  new Promise((resolve) => {
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    const socket = tls.connect({ host: base.hostname, port: Number(base.port || 443), servername: base.hostname, minVersion: version, maxVersion: version }, () => done(true));
    socket.on("error", () => done(false));
    socket.setTimeout(10_000, () => done(false));
  });

async function main() {
  console.log(`ตรวจ ${base.origin} · ${REQUESTS} คำขอต่อเส้น เว้น ${PAUSE} ms · เวลารวมเครือข่ายจากเครื่องนี้\n`);

  if (base.protocol === "https:") {
    line("129", (await tlsAccepts("TLSv1.3")) ? "ผ่าน" : "ไม่ผ่าน", "ต่อ TLS 1.3 ได้");
    line("129", "ข้อมูล", (await tlsAccepts("TLSv1.2")) ? "ยังรับ TLS 1.2 (ตั้งใจ ให้เครื่องเก่าเข้าได้)" : "ไม่รับ TLS 1.2 แล้ว");
  } else line("129", "ข้าม", "ไม่ใช่ https");

  const login = await get("/login", false);
  if (login.status !== 200) stop(`เปิด /login ไม่ได้ (${login.error ?? login.status})`);
  const wanted = [
    ["x-content-type-options", /nosniff/i],
    ["referrer-policy", /./],
    ["x-frame-options", /deny|sameorigin/i],
    ...(base.protocol === "https:" ? [["strict-transport-security", /max-age=[1-9]/i]] : []),
  ];
  for (const [name, rule] of wanted) {
    const value = login.headers.get(name) ?? "";
    line("ความปลอดภัย", rule.test(value) ? "ผ่าน" : "ไม่ผ่าน", `${name}: ${value || "ไม่มี"}`);
  }
  line("ความปลอดภัย", "ข้อมูล", `content-security-policy: ${login.headers.get("content-security-policy") ? "มี" : "ไม่มี"}`);

  const jsonLd = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(login.body)?.[1];
  let schema = null;
  try {
    schema = jsonLd ? JSON.parse(jsonLd) : null;
  } catch {
    // JSON เสีย = ไม่ผ่าน
  }
  line("59", schema?.["@context"] ? "ผ่าน" : "ไม่ผ่าน", `JSON-LD ในหน้า /login ${schema?.["@context"] ? "มีและอ่านได้" : jsonLd ? "มีแต่อ่านไม่ได้" : "ไม่มี"}`);
  const robots = await get("/robots.txt", false);
  const hasRobots = robots.status === 200 && /user-agent/i.test(robots.body);
  line("59", "ข้อมูล", `robots.txt ${hasRobots ? "มี" : `ไม่มี (${robots.error ?? robots.status})`} · meta robots ${/<meta[^>]*name="robots"/i.test(login.body) ? "มี" : "ไม่มี"}`);

  for (const path of ["/api/chat/channels", "/api/chat/unread", "/api/report-task/tasks"]) await measure(path, () => getAuthed(path));

  // ฟีดรายงานทีละชุด (แถว 153): ชุดแรกบอกจำนวนชุดกับเลขรุ่น ชุดถัดไปต้องส่งเลขรุ่นเดียวกัน
  const first = await getAuthed(`${FEED}?part=0`);
  const parts = Number(first.headers.get("x-parts")) || 0;
  let version = first.headers.get("x-data-version") ?? "";
  line("153", first.status === 200 && parts > 0 ? "ผ่าน" : "ไม่ผ่าน", parts > 0 ? `ฟีดรายงานแบ่งเป็น ${parts} ชุด (X-Parts)` : `ไม่มี X-Parts (${first.error ?? first.status}) — โค้ดแบ่งชุดยังไม่ขึ้นเว็บ หรือบริษัทนี้ยังไม่มีฟีด`);
  await measure(`${FEED}?part=0`, () => getAuthed(`${FEED}?part=0`));
  if (parts > 1) {
    await measure(`${FEED}?part=1`, async () => {
      const r = await getAuthed(`${FEED}?part=1&v=${encodeURIComponent(version)}`);
      if (r.status !== 409) return r;
      // มีคนส่งรายงานระหว่างวัด เลขรุ่นขยับ — ถามรุ่นใหม่แล้วไม่นับรอบนี้
      version = (await getAuthed(`${FEED}?part=0`)).headers.get("x-data-version") ?? version;
      return null;
    });
  } else line("159", "ข้าม", "ฟีดชุดถัดไป — บริษัทนี้มีชุดเดียว");

  line("13, 77, 150 / 25–27, 81 / 57, 118 / 136 / 145", "ข้อมูล", "มองจากภายนอกไม่เห็น ตรวจบนเครื่องหรือในหน้าเว็บ");
  line("156", "ข้อมูล", `LCP วัดด้วย: npx lighthouse ${base.origin}/login --only-categories=performance --form-factor=mobile`);
  console.log(failed ? `\nไม่ผ่าน ${failed} ข้อ` : "\nผ่านทุกข้อที่ตรวจได้จากภายนอก");
  process.exitCode = failed ? 1 : 0;
}

await main().catch((error) => {
  console.error(error instanceof Stop ? error.message : `ตรวจไม่สำเร็จ (${error?.name ?? "error"})`);
  process.exitCode = 2;
});

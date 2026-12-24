// ตัวตรวจเว็บจริงหลังดีพอย (scripts/tor/verify-live.mjs) — ทดสอบกับเซิร์ฟเวอร์จำลองในเครื่องเท่านั้น
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/tor/verify-live.mjs", import.meta.url));
const TOKEN = "header.SECRET-token_1.sig";

type Options = { status?: number; delay?: number; parts?: number; bumpOnce?: boolean };

async function run(options: Options = {}, cookie = `sb_refresh=REFRESH; sb_access=${TOKEN}`) {
  const seen: Pick<IncomingMessage, "method" | "url" | "headers">[] = [];
  let version = 7;
  let bumped = false;
  let active = 0;
  let maxActive = 0;
  const server = createServer(async (req, res) => {
    seen.push({ method: req.method, url: req.url, headers: req.headers });
    maxActive = Math.max(maxActive, ++active);
    res.on("finish", () => active--);
    const url = new URL(req.url!, "http://x");
    if (url.pathname === "/login") {
      res.setHeader("X-Content-Type-Options", "nosniff").setHeader("Referrer-Policy", "strict-origin").setHeader("X-Frame-Options", "DENY");
      return res.end('<script type="application/ld+json">{"@context":"https://schema.org"}</script>');
    }
    if (url.pathname === "/robots.txt") return res.writeHead(404).end();
    if (options.delay) await new Promise((r) => setTimeout(r, options.delay));
    if (options.status) return res.writeHead(options.status, { location: "/" }).end();
    if (url.pathname.endsWith("/report-feed")) {
      if (url.searchParams.get("part") === "1") {
        if (options.bumpOnce && !bumped) {
          bumped = true;
          version++;
        }
        if (url.searchParams.get("v") !== String(version)) return res.writeHead(409).end("{}");
      }
      res.setHeader("X-Parts", String(options.parts ?? 3)).setHeader("X-Data-Version", String(version));
    }
    res.end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const out = await new Promise<{ code: number; text: string }>((resolve) =>
    execFile(process.execPath, [SCRIPT, base], { env: { ...process.env, SB_COOKIE: cookie, REQUESTS: "4", PAUSE_MS: "0" } }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr }),
    ),
  );
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  return { ...out, seen, maxActive };
}

test("ผ่านครบ: GET อย่างเดียว ทีละคำขอ เฉพาะเส้นที่กำหนด · ไม่ส่ง sb_refresh · ไม่พิมพ์คุกกี้", async () => {
  const { code, text, seen, maxActive } = await run();
  assert.equal(code, 0, text);
  assert.ok(seen.every((r) => r.method === "GET"));
  assert.equal(maxActive, 1);
  const allowed = new Set(["/login", "/robots.txt", "/api/chat/channels", "/api/chat/unread", "/api/report-task/tasks", "/api/report-task/store/report-feed"]);
  assert.ok(seen.every((r) => allowed.has(r.url!.split("?")[0]!)));
  assert.ok(seen.every((r) => !String(r.headers.cookie ?? "").includes("REFRESH")));
  assert.ok(seen.filter((r) => r.url!.startsWith("/api/")).every((r) => r.headers.cookie === `sb_access=${TOKEN}`));
  assert.ok(!text.includes("SECRET") && !text.includes("REFRESH"));
  assert.match(text, /\[ผ่าน\] แถว 153/);
});

test("มีคนแก้ฟีดระหว่างวัด (409) ไม่นับเป็นไม่ผ่าน", async () => {
  const { code, text } = await run({ bumpOnce: true });
  assert.equal(code, 0, text);
  assert.match(text, /part=1 .* 3 คำขอ/);
});

test("ช้าเกิน 300 ms หรือไม่มี X-Parts = ไม่ผ่าน", async () => {
  const slow = await run({ delay: 330 });
  assert.equal(slow.code, 1);
  assert.match(slow.text, /\[ไม่ผ่าน\] แถว 159/);
  const old = await run({ parts: 0 });
  assert.equal(old.code, 1);
  assert.match(old.text, /\[ไม่ผ่าน\] แถว 153/);
});

test("คุกกี้หมดอายุ / บัญชีไม่มีบริษัท / คุกกี้เพี้ยน = หยุดและบอกเหตุผล ไม่หลุดค่าออกมา", async () => {
  const expired = await run({ status: 401 });
  assert.equal(expired.code, 2);
  assert.match(expired.text, /หมดอายุ/);
  const noOrg = await run({ status: 307 });
  assert.equal(noOrg.code, 2);
  assert.match(noOrg.text, /สังกัดบริษัท/);
  const broken = await run({}, "sb_access=SECRET\nvalue");
  assert.equal(broken.code, 2);
  assert.ok(!broken.text.includes("SECRET"));
  assert.equal(broken.seen.length, 0);
});

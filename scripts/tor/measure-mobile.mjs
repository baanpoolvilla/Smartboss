#!/usr/bin/env node
// TOR แถว 156–158 — LCP / INP / CLS ของ LINE Mini App (/m) บนมือถือจำลอง ผ่าน Chrome CDP (ไม่ต้องติดตั้งแพ็กเกจ)
//   COOKIE="sb_access=..." CHROME_PATH=/usr/bin/chromium node scripts/tor/measure-mobile.mjs
//   ค่าเริ่มต้น http://127.0.0.1:3000/m · CPU ช้า 4 เท่า · 9 Mbps · ค่ากลาง 3 รอบ (BASE, PATHS, ROUNDS, DOWN_KBPS, LATENCY_MS)
// แตะเฉพาะปุ่มแถบเมนูล่าง — ไม่กดลงเวลาหรือส่งคำขอใด ๆ
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = (process.env.BASE || "http://127.0.0.1:3000").replace(/\/$/, "");
const PATHS = (process.env.PATHS || "/m").split(",");
const ROUNDS = Number(process.env.ROUNDS || 3);
const DOWN_KBPS = Number(process.env.DOWN_KBPS || 9000);
const LATENCY_MS = Number(process.env.LATENCY_MS || 60);
const COOKIE = process.env.COOKIE || "";
const die = (m) => {
  console.error(m);
  process.exit(2);
};
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(BASE).hostname) && process.env.ALLOW_REMOTE !== "1")
  die("BASE ไม่ใช่เครื่องนี้ — ถ้าเป็นเครื่องทดสอบจริง ๆ ตั้ง ALLOW_REMOTE=1");
if (typeof WebSocket !== "function") die("ต้องใช้ Node 22 ขึ้นไป (ไม่มี WebSocket ในตัว)");
const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => p && existsSync(p));
if (!chrome) die("ไม่พบ Chrome/Chromium — ติดตั้ง Google Chrome (.deb) ใน WSL หรือชี้ CHROME_PATH=");

const profile = mkdtempSync(join(tmpdir(), "sb-cdp-"));
const browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-sandbox", "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
const cleanup = async () => {
  ws?.close();
  if (browser.exitCode === null) {
    const gone = new Promise((r) => browser.once("exit", r));
    browser.kill();
    await Promise.race([gone, sleep(5000)]);
  }
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
};

const OBSERVE = `(() => {
  const m = (window.__tor = { lcp: 0, cls: 0, inp: 0, taps: 0 });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  let sum = 0, first = 0, prev = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue;
    if (e.startTime - prev > 1000 || e.startTime - first > 5000) { sum = 0; first = e.startTime; }
    prev = e.startTime; sum += e.value; m.cls = Math.max(m.cls, sum); } }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) m.inp = Math.max(m.inp, e.duration); })
    .observe({ type: "event", buffered: true, durationThreshold: 16 });
})();`;

try {
  let port;
  for (let i = 0; i < 150 && !port; i++) {
    await sleep(100);
    try {
      port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n");
    } catch {}
  }
  if (!port) throw new Error("Chrome ไม่เปิดช่องควบคุม");
  ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = () => reject(new Error("ต่อ Chrome ไม่ได้")))));

  let seq = 0;
  const waiting = new Map();
  const inflight = new Set();
  let lastNet = Date.now();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id) {
      const w = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? w.reject(new Error(msg.error.message)) : w.resolve(msg.result);
    } else if (msg.method === "Network.requestWillBeSent") {
      // ท่อสด (SSE) ไม่มีวันจบ ไม่นับ
      if (msg.params.type !== "EventSource" && !msg.params.request.url.includes("/api/realtime")) inflight.add(msg.params.requestId);
      lastNet = Date.now();
    } else if (msg.method === "Network.loadingFinished" || msg.method === "Network.loadingFailed") {
      inflight.delete(msg.params.requestId);
      lastNet = Date.now();
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      waiting.set(++seq, { resolve, reject });
      ws.send(JSON.stringify({ id: seq, method, params, sessionId }));
    });
  const idle = async (max = 30_000) => {
    const end = Date.now() + max;
    await sleep(500);
    while (Date.now() < end && (inflight.size > 0 || Date.now() - lastNet < 1500)) await sleep(100);
  };

  const measure = async (path) => {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const s = (method, params) => send(method, params, sessionId);
    const value = async (expression) => (await s("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    await s("Page.enable");
    await s("Network.enable");
    await s("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await s("Emulation.setTouchEmulationEnabled", { enabled: true });
    await s("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36" });
    for (const pair of COOKIE.split(";").map((c) => c.trim()).filter(Boolean)) {
      const i = pair.indexOf("=");
      await s("Network.setCookie", { name: pair.slice(0, i), value: pair.slice(i + 1), url: BASE });
    }
    await s("Network.emulateNetworkConditions", { offline: false, latency: LATENCY_MS, downloadThroughput: (DOWN_KBPS * 1000) / 8, uploadThroughput: (DOWN_KBPS * 1000) / 16 });
    await s("Emulation.setCPUThrottlingRate", { rate: 4 });
    await s("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVE });
    inflight.clear();
    await s("Page.navigate", { url: BASE + path });
    await idle();
    await sleep(1000);
    const lcp = await value("window.__tor.lcp");
    const signedIn = await value(`!!document.querySelector('nav button[aria-current="page"]')`);
    if (path === "/m" && COOKIE && !signedIn) throw new Error("ให้ COOKIE แล้วแต่ /m ยังไม่เข้าสู่ระบบ (token หมดอายุ?) — ผลจะเป็นของหน้าล็อกอิน");
    const count = await value("document.querySelectorAll('nav button').length");
    let taps = 0;
    // แตะทุกแท็บแล้ววนกลับแท็บแรก
    for (let i = 1; i <= count && signedIn; i++) {
      const box = await value(`(() => { const r = document.querySelectorAll('nav button')[${i % count}].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await s("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [box] });
      await sleep(60);
      await s("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      taps++;
      await idle(10_000);
    }
    const m = await value("window.__tor");
    await send("Target.disposeBrowserContext", { browserContextId });
    if (!lcp) throw new Error(`${path}: อ่าน LCP ไม่ได้`);
    return { lcp, cls: m.cls, inp: taps ? m.inp || 16 : null, taps, signedIn };
  };

  const median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
  let failed = false;
  let incomplete = false;
  console.log(`มือถือจำลอง CPU ช้า 4 เท่า · ${DOWN_KBPS / 1000} Mbps · หน่วง ${LATENCY_MS} ms · ค่ากลาง ${ROUNDS} รอบ`);
  for (const path of PATHS) {
    const runs = [];
    for (let i = 0; i < ROUNDS; i++) runs.push(await measure(path));
    const lcp = median(runs.map((r) => r.lcp));
    const cls = median(runs.map((r) => r.cls));
    const inp = runs[0].inp === null ? null : median(runs.map((r) => r.inp));
    const ok = lcp <= 2500 && cls <= 0.1 && (inp === null || inp <= 200);
    failed ||= !ok;
    incomplete ||= inp === null || !runs[0].signedIn;
    console.log(`${ok ? "ผ่าน " : "ไม่ผ่าน"} ${path}${runs[0].signedIn ? "" : " (ยังไม่เข้าสู่ระบบ)"}  LCP=${(lcp / 1000).toFixed(2)}s INP=${inp === null ? "ไม่ได้วัด" : `${Math.round(inp)}ms (แตะ ${runs[0].taps} ครั้ง)`} CLS=${cls.toFixed(3)}`);
  }
  process.exitCode = failed ? 1 : incomplete ? 3 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
}

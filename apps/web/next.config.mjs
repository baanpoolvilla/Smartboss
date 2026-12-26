import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";
import { securityHeaderRules } from "./lib/security-headers.mjs";

/**
 * รากของ monorepo — ต้องบอกเอง: Next 16.4 ไม่เดาให้เมื่อรากนั้นเป็น home ของผู้ใช้
 * (บนเครื่องจริง /opt/smartboss คือ home ของผู้ใช้ smartboss ⇒ หา next/package.json ไม่เจอ build ล้ม)
 */
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * รหัสของ build นี้ — ฝังลงทั้งฝั่ง client และ server ตอน build (NEXT_PUBLIC_BUILD_ID)
 * หน้าเว็บที่เปิดค้างไว้เทียบกับ /api/version เป็นระยะ ถ้าไม่ตรง = มีการ deploy ใหม่แล้ว
 * แต่แท็บ/แอปนี้ยังรันโค้ดเก่า → ขึ้นแถบ "มีเวอร์ชันใหม่" (components/shell/app-update-notice.tsx)
 */
function buildId() {
  let sha = "dev";
  try {
    sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    // ไม่มี git (เช่น build ใน container) — ใช้เวลาอย่างเดียว
  }
  return `${sha}-${Date.now().toString(36)}`;
}

/**
 * โฟลเดอร์ build — บนเครื่องจริง deploy/release.sh build ลงช่องว่าง (.next-a / .next-b) แล้วค่อยชี้มา
 * ตัวที่ให้บริการอยู่จึงไม่ถูกเขียนทับ · เครื่องพัฒนาไม่มีไฟล์ชี้ = .next ตามเดิม (ดู deploy/web-slots.sh)
 */
function distDir() {
  if (process.env.NEXT_DIST_DIR) return process.env.NEXT_DIST_DIR;
  try {
    const slot = readFileSync(path.join(repoRoot, "apps/web/.next-current"), "utf8").trim();
    if (slot === ".next-a" || slot === ".next-b") return slot;
  } catch {
    // ไม่มีไฟล์ชี้
  }
  return ".next";
}

/** @type {import('next').NextConfig} */
/*
 * X-Frame-Options ไม่อยู่ในนี้แล้ว — ย้ายไปตั้งใน proxy.ts (middleware) แทน
 * เพราะต้อง**ยกเว้น** /m (LINE Mini App ซึ่งต้องถูกฝังอยู่ในเว็บวิวของ LINE ได้)
 * และพิสูจน์แล้วว่า headers() ของไฟล์นี้เป็นชั้นที่ชนะเสมอไม่ว่า middleware
 * จะตั้งค่าอะไรมาก็ตาม (ทดสอบจริงตอนไล่บั๊กนี้) — ถ้าประกาศ DENY แบบ blanket
 * ไว้ที่นี่จะไม่มีทางยกเว้นเส้นทางไหนได้เลยไม่ว่าจะเขียน source pattern ยังไง
 */
// หัวอื่น (nosniff, CSP, Permissions-Policy) อยู่ใน lib/security-headers.mjs

// 7z-wasm / heic-convert โหลดไฟล์ .wasm ข้างแพ็กเกจเอง — ให้ Node require ตรงจาก node_modules (หน้าดูไฟล์)
const NATIVE_EXTERNALS = ["argon2", "@prisma/client", ".prisma/client", "ioredis", "7z-wasm", "heic-convert"];

const nextConfig = {
  reactStrictMode: true,
  distDir: distDir(),
  poweredByHeader: false,
  // ตรวจชนิดข้อมูลบนเครื่องจริง (2 CPU / 4 GB) กินแรมราว 2 GB จนต้องใช้ swap และดีพอยนานมาก (26 ธ.ค. 2569)
  // release.sh จึงข้าม เพราะรัน tsc บนเครื่องพัฒนาก่อน commit อยู่แล้ว · ที่อื่นยังตรวจตามเดิม
  typescript: { ignoreBuildErrors: process.env.NEXT_SKIP_TYPECHECK === "1" },
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  env: {
    NEXT_PUBLIC_BUILD_ID: buildId(),
  },
  /*
   * เครื่อง dev รัน Next อยู่ในบ WSL แล้วเปิดเว็บจาก Windows จึงต้อง bind 0.0.0.0
   * Next 16 ถือว่าการเข้าผ่านโฮสต์ที่ไม่ใช่ตัวเองเป็น cross-origin แล้ว **บล็อก
   * /_next/* ทิ้งเงียบ ๆ** ผลคือ client bundle โหลดไม่ครบ React ไม่ hydrate
   * ทั้งแอป — หน้าเว็บยังขึ้น (SSR) แต่กดอะไรไม่ได้เลย และไม่มี error ให้เห็น
   *
   * มีผลเฉพาะ dev — production ไม่ใช้ค่านี้
   */
  allowedDevOrigins: ["127.0.0.1", "localhost", "172.18.6.210", "192.168.1.120"],
  transpilePackages: ["@smartboss/ui", "@smartboss/auth", "@smartboss/database"],
  /*
   * argon2 / prisma / ioredis เป็น native module — bundle ไม่ได้ ต้องให้ Node require เอง
   *
   * เดิมมี webpack() ทำงานซ้ำบรรทัดนี้อีกรอบ ตัดออกตอนขึ้น Next 16 เพราะ
   * Turbopack เป็นค่าเริ่มต้นแล้วและ build จะ error ทันทีถ้ามี webpack config ค้างอยู่
   */
  serverExternalPackages: NATIVE_EXTERNALS,
  /*
   * ค่าเริ่มต้นของ Next คือ 1MB — ต่ำกว่ารูปถ่ายมือถือทั่วไปแทบทุกใบ
   * (รูปโปรไฟล์จำกัดไว้ 5MB ที่ apps/web/app/(shell)/account/actions.ts)
   * ไม่ตั้งตรงนี้ให้ตามกัน ทุก Server Action ที่รับไฟล์ใหญ่กว่า 1MB จะโดน Next
   * ปัดตกเองก่อนถึงโค้ดเรา ด้วย 500 ที่ไม่มีข้อความ (เจอจริงตอน deploy ฟีเจอร์
   * รูปโปรไฟล์ — log ฝั่งเซิร์ฟเวอร์เท่านั้นที่บอกว่า "Body exceeded 1 MB limit")
   *
   * 6mb เคยพอสำหรับฟอร์มที่รับรูปเดียว แต่ฟอร์ม PR/PO ("ยืนยันดำเนินการ" /
   * "รับของ") รับได้หลายรูปพร้อมกัน (ImagePickerRow's แกลเลอรี่ multiple —
   * po-actions.tsx) — มือถือรุ่นใหม่ถ่ายรูปเดียวก็ 3-8MB แล้ว แนบสัก 2-3 รูป
   * ก็ทะลุ 6mb ได้ง่าย ๆ แล้วเจอ 500 หน้าดำแบบเดียวกับตอนรูปโปรไฟล์เดิม
   * ("รอกข้อมูล ใส่รูป กดบันทึก ขึ้นดำ") ตั้งสูงกว่าเดิมพอให้แนบได้หลายรูปจริง
   * โดยยังเผื่อ overhead ของ multipart encoding
   */
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb",
    },
    /*
     * Next 16: เมื่อมี proxy.ts (middleware) ทุก request ที่ผ่านมันถูกพักไว้ในหน่วยความจำ
     * แล้วตัดทิ้งที่ 10MB เป็นค่าเริ่มต้น — ชั้นนี้อยู่ "ก่อน" bodySizeLimit ด้านบน จึงทำให้
     * ฟอร์มใบงานซ่อม/PR/PO และไฟล์แชทพังที่ 10MB ทั้งที่ตั้ง 25mb แล้ว (log บนเครื่องจริง:
     * "Request body exceeded 10MB for /maintenance/work-orders/new" → "Unexpected end of form")
     * ตั้งให้เท่ากับเพดานของ Caddy (deploy/Caddyfile request_body max_size 25MB)
     */
    proxyClientMaxBodySize: "25mb",
  },
  async headers() {
    return securityHeaderRules;
  },
  /*
   * report-feed ย้ายไปอยู่ใต้ /report-task/report-feed แล้ว แต่แจ้งเตือนเก่าที่
   * ถูกสร้างไว้ก่อนหน้านั้น (รวมถึงลิงก์ที่ผู้ใช้บุ๊กมาร์ก/แชร์กันไว้) ยังเก็บ
   * พาธเดิม /report-feed?... ไว้ในตัว กดแล้วเลย 404 — redirect นี้พาไปหน้าถูกให้
   * อัตโนมัติ (Next จะส่ง query string เดิม เช่น ?topic=&post= ต่อไปให้เอง)
   */
  async redirects() {
    return [
      { source: "/report-feed", destination: "/chat-report/report-feed", permanent: false },
      // คู่มือติดตั้งแอป (public/guide.html — เปิดได้โดยไม่ต้องล็อกอิน) ลิงก์สั้นไว้ส่งให้พนักงาน
      { source: "/guide", destination: "/guide.html", permanent: false },
      { source: "/install", destination: "/guide.html", permanent: false },
      // แชท + รายงาน ย้ายออกจาก "รายงานและงาน" มาเป็นโมดูล "Chat & Report" — แจ้งเตือน/Web Push/
      // ลิงก์ในโพสต์ที่เก็บพาธเดิมไว้ ยังเปิดถูกหน้า (query เช่น ?c= ?topic= &post= ติดไปด้วย)
      { source: "/report-task/chat", destination: "/chat-report/chat", permanent: false },
      { source: "/report-task/report-feed", destination: "/chat-report/report-feed", permanent: false },
      // "แจ้งบัค" ของ user ย้ายออกจากรายงานและงานมาเป็นโมดูลของตัวเอง — แจ้งเตือน/
      // ลิงก์เก่าที่ยังเก็บพาธเดิมไว้ให้ไปหน้าใหม่ (รวมหน้ารายละเอียดตั๋ว)
      { source: "/report-task/issue-reports", destination: "/issue-reports", permanent: false },
      { source: "/report-task/issue-reports/:id", destination: "/issue-reports/:id", permanent: false },
    ];
  },
};

export default createNextIntlPlugin("./i18n/request.ts")(nextConfig);

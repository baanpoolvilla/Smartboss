import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { freemem, tmpdir } from "node:os";
import { join } from "node:path";

import { runSoffice, SofficeTimeoutError } from "@/lib/run-soffice";

import { needsOfficeConversion, supportsDocThumbnail } from "./thumbnail-support";

export { supportsDocThumbnail };

const execFileAsync = promisify(execFile);

/**
 * สร้างภาพหน้าแรกของ pdf/word/excel/ppt ไว้แสดงแทนไอคอนเฉย ๆ (ดูแผนเต็มที่
 * docs/attachment-thumbnail-plan-2026-09-14.md) — **best effort ล้วน ๆ**
 * ห้าม throw ออกไปทำให้การอัปโหลดไฟล์จริงพังตามไปด้วยเด็ดขาด ผู้เรียก
 * (upload route) เจอ null แล้วต้องแค่ข้าม thumbUrl ไป ไม่ใช่ fail ทั้งคำขอ
 *
 * เครื่อง prod เป็น e2-medium (2 vCPU / 4GB) ที่ตึงอยู่แล้วแม้สภาพปกติ
 * (`next build` เองยังต้องระวัง OOM) จึงรัดกุมเป็นพิเศษกว่าปกติ:
 *   - แปลงได้ทีละ 1 งานทั้งเซิร์ฟเวอร์ (ทุก org รวมกัน) งานที่มาซ้อนต่อคิว
 *   - เช็ก free memory ก่อนเริ่มทุกครั้ง ต่ำกว่าเกณฑ์ก็ข้ามเลยเหมือนกัน
 *
 * ── คิว ──
 * ส่งหลายไฟล์พร้อมกัน หรือเปิดหน้าที่มี PDF หลายไฟล์ ถ้าข้ามทันทีจะได้รูปแค่ไฟล์แรก จึงต่อคิว
 * PDF ใช้เวลาไม่ถึงวินาที · office รอได้ไม่เกิน OFFICE_MAX_WAIT_MS เพราะคำขออัปโหลดรออยู่
 * เกินนั้นข้าม (การ์ดไอคอนรับไว้)
 *
 * ⚠ ต้องติดตั้ง poppler-utils (pdftoppm) และ libreoffice (soffice) บนเซิร์ฟเวอร์
 * ไม่มีจะไม่มีรูปเลยโดยหน้าเว็บไม่ฟ้อง — log ขึ้น `spawn pdftoppm ENOENT` (เช็กด้วย deploy/check-vm.sh)
 */
const MIN_FREE_MEM_BYTES = 600 * 1024 * 1024;
const MAX_PDF_WAITERS = 10;
const MAX_OFFICE_WAITERS = 5;
const OFFICE_MAX_WAIT_MS = 30_000;
const SOFFICE_TIMEOUT_MS = 25_000;
const PDFTOPPM_TIMEOUT_MS = 10_000;

/** ตัวส่งออก PDF ของ LibreOffice ตามชนิดไฟล์ — ใช้สั่งให้ออกแค่หน้าแรก */
const PDF_EXPORT_FILTER: Record<string, string> = {
  doc: "writer_pdf_Export",
  docx: "writer_pdf_Export",
  xls: "calc_pdf_Export",
  xlsx: "calc_pdf_Export",
  ppt: "impress_pdf_Export",
  pptx: "impress_pdf_Export",
};

let busy = false;
/** งานที่รอคิวอยู่ — ตอนปล่อยงานจะส่ง "busy" ต่อให้คนแรกในคิวเลย ไม่ปล่อยให้ว่างก่อน */
const waiters: Array<{ office: boolean; go: () => void }> = [];

async function acquire(ext: string): Promise<boolean> {
  if (!busy) {
    busy = true;
    return true;
  }
  const office = needsOfficeConversion(ext);
  const max = office ? MAX_OFFICE_WAITERS : MAX_PDF_WAITERS;
  if (waiters.filter((w) => w.office === office).length >= max) return false;
  return new Promise<boolean>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiter = {
      office,
      go: () => {
        clearTimeout(timer);
        resolve(true);
      },
    };
    waiters.push(waiter);
    if (office) {
      timer = setTimeout(() => {
        const i = waiters.indexOf(waiter);
        if (i >= 0) waiters.splice(i, 1);
        resolve(false);
      }, OFFICE_MAX_WAIT_MS);
    }
  });
}

function release() {
  const next = waiters.shift();
  if (next) next.go();
  else busy = false;
}

export async function generateDocThumbnail(bytes: Uint8Array, ext: string): Promise<Buffer | null> {
  if (!supportsDocThumbnail(ext)) return null;
  if (!(await acquire(ext))) {
    console.warn("[doc-thumbnail] ข้าม — มีงานแปลงอื่นกำลังทำอยู่แล้ว (concurrency จำกัดไว้ที่ 1)");
    return null;
  }
  try {
    if (freemem() < MIN_FREE_MEM_BYTES) {
      console.warn("[doc-thumbnail] ข้าม — free memory ต่ำกว่าเกณฑ์");
      return null;
    }
    return await renderThumbnail(bytes, ext);
  } catch (err) {
    // ครอบคลุมทุกสาเหตุ: ไม่มี soffice/pdftoppm ติดตั้ง, timeout, ไฟล์เสีย,
    // exit code ผิด — ผู้เรียกเห็นแค่ null เหมือนกันหมด ไม่สนใจสาเหตุ
    console.error("[doc-thumbnail] แปลงไม่สำเร็จ", err);
    return null;
  } finally {
    release();
  }
}

async function renderThumbnail(bytes: Uint8Array, ext: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "report-thumb-"));
  try {
    const inputPath = join(dir, `in.${ext}`);
    await writeFile(inputPath, bytes);

    let pdfPath = inputPath;
    if (needsOfficeConversion(ext)) {
      const convert = (target: string, timeoutMs: number) =>
        runSoffice([
          "--headless",
          "--norestore",
          // profile แยกต่อการแปลง — soffice หลายอันพร้อมกันแย่ง lock โปรไฟล์
          // เดียวกันจะ error (ปัญหารู้กันดีของ LibreOffice headless) แม้จะ
          // จำกัด concurrency ไว้ที่ 1 แล้วก็ตาม ใส่ไว้กันเหนียวเผื่อมีของเก่า
          // ค้างจาก process ที่ถูกฆ่าไปก่อนหน้า
          `-env:UserInstallation=file://${join(dir, "lo-profile")}`,
          "--convert-to",
          target,
          "--outdir",
          dir,
          inputPath,
        ], timeoutMs);
      pdfPath = join(dir, "in.pdf");
      // รูปใช้แค่หน้าแรก — Excel/Word ยาว ๆ ไม่ต้องส่งออกทั้งเล่ม
      const startedAt = Date.now();
      const filter = PDF_EXPORT_FILTER[ext];
      try {
        await convert(
          filter ? `pdf:${filter}:{"PageRange":{"type":"string","value":"1"}}` : "pdf",
          SOFFICE_TIMEOUT_MS
        );
        if (!(await readdir(dir)).includes("in.pdf")) throw new Error("soffice ไม่ได้สร้าง PDF");
      } catch (err) {
        // LibreOffice รุ่นที่ไม่รู้จักตัวเลือกนี้ → ลองแบบเดิมในเวลาที่เหลือ
        const left = SOFFICE_TIMEOUT_MS - (Date.now() - startedAt);
        if (!filter || err instanceof SofficeTimeoutError || left < 3_000) throw err;
        await convert("pdf", left);
      }
    }

    const outPrefix = join(dir, "page");
    await execFileAsync(
      "pdftoppm",
      ["-png", "-f", "1", "-l", "1", "-scale-to", "720", pdfPath, outPrefix],
      { timeout: PDFTOPPM_TIMEOUT_MS, killSignal: "SIGKILL" }
    );

    // ไม่ hardcode ชื่อไฟล์ผลลัพธ์เป็น "page-1.png" ตรง ๆ — pdftoppm ใส่เลข
    // หน้าโดยเติมศูนย์ตามจำนวนหน้ารวมของเอกสารต้นทาง (ไม่ใช่ตามช่วงที่ขอ)
    // เอกสารที่มีมากกว่า 9 หน้าจะได้ "page-01.png" ถึง "page-001.png" ถ้าเกิน
    // 99 หน้า — หาไฟล์จริงในโฟลเดอร์แทนการเดาชื่อ
    const files = await readdir(dir);
    const pageFile = files.find((f) => f.startsWith("page-") && f.endsWith(".png"));
    if (!pageFile) throw new Error("pdftoppm ไม่ได้สร้างไฟล์ผลลัพธ์");
    return await readFile(join(dir, pageFile));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

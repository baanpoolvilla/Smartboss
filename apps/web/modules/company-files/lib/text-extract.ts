import "server-only";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { previewPdfKey } from "@/lib/doc-preview";
import { previewInfo } from "@/lib/doc-preview-server";
import { runInProcessGroup } from "@/lib/run-soffice";
import { readStoredBytes } from "@/lib/storage";
import { cleanText, decodeText, MAX_BYTES, type TextKind } from "./text-rules";

const PDF_TIMEOUT_MS = 20_000;
const MAX_PAGES = 300;
/** อ่านผลลัพธ์กลับไม่เกินนี้ (ไทย 1 ตัวอักษร = 3 ไบต์ + ช่องว่างจัดตาราง) */
const MAX_OUT_BYTES = 8 * 1024 * 1024;

/** ตัวแปลงไฟล์กำลังยุ่ง/หน่วยความจำต่ำ — ลองใหม่ครั้งหน้า ไม่นับว่าไฟล์เสีย */
export class ExtractBusyError extends Error {}

/** ข้อความในไฟล์ — แปลงใน process แยกทั้งหมด ไม่ค้างเว็บ · โยน error เมื่ออ่านไม่ได้ */
export async function extractText(key: string, kind: TextKind): Promise<string> {
  if (kind === "office") {
    // ใช้ตัวแปลงเดียวกับหน้าดูไฟล์ (คิว หน่วยความจำ และ PDF ที่เก็บไว้ชุดเดียวกัน) ไม่เปิด soffice ซ้อนอีกตัว
    const info = await previewInfo(key);
    if (info === "busy") throw new ExtractBusyError("ตัวแปลงไฟล์ไม่ว่าง");
    if (typeof info === "string") throw new Error(`แปลงไฟล์ไม่ได้ (${info})`);
    return pdfText(await bytesOf(previewPdfKey(key), Infinity));
  }
  const bytes = await bytesOf(key, MAX_BYTES[kind]);
  return kind === "pdf" ? pdfText(bytes) : cleanText(decodeText(bytes));
}

async function bytesOf(key: string, max: number): Promise<Uint8Array> {
  const bytes = await readStoredBytes(key);
  if (!bytes) throw new Error("ไม่พบไฟล์ในที่เก็บ");
  if (bytes.length > max) throw new Error("ไฟล์ใหญ่เกินกำหนด");
  return bytes;
}

async function pdfText(pdf: Uint8Array): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "file-text-"));
  try {
    const input = join(dir, "in.pdf"), output = join(dir, "out.txt");
    await writeFile(input, pdf);
    // -layout: แถวในตารางอยู่บรรทัดเดียวกัน ไม่งั้นช่องสลับแถวแล้ว AI จับคู่ตัวเลขผิด
    const args = ["-layout", "-enc", "UTF-8", "-l", String(MAX_PAGES), input, output];
    if (process.platform === "linux") await runInProcessGroup("nice", ["-n", "10", "pdftotext", ...args], PDF_TIMEOUT_MS);
    else await runInProcessGroup("pdftotext", args, PDF_TIMEOUT_MS);
    const file = await open(output);
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(MAX_OUT_BYTES), 0, MAX_OUT_BYTES, 0);
      return cleanText(buffer.toString("utf8", 0, bytesRead));
    } finally {
      await file.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

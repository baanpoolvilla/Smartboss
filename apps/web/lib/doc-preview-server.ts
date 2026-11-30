import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { freemem, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { readStoredBytes, putStoredFileAtKey, storedFileExists } from "@/lib/storage";
import {
  extOfName,
  HEIC_EXTS,
  MAX_PREVIEW_PAGES,
  OFFICE_PREVIEW_EXTS,
  PDF_LIKE_EXTS,
  previewPageKey,
  previewPdfKey,
  previewVideoKey,
  ZIP_EXTS,
} from "@/lib/doc-preview";
import { listZip, parse7zList, type ZipListing } from "@/lib/zip-listing";

const run = promisify(execFile);

/**
 * หน้าดูไฟล์แบบ Google Drive — ฝั่งเซิร์ฟเวอร์ (ดู lib/doc-preview.ts)
 *
 * Office → PDF ด้วย soffice ครั้งเดียวแล้วเก็บ `<ไฟล์>.preview.pdf` · PDF → รูปทีละหน้าด้วย pdftoppm
 * เก็บ `<ไฟล์>.p<n>.png` คนถัดไปเปิดได้ทันทีไม่ต้องแปลงซ้ำ
 *
 * เครื่อง prod 2 vCPU / 4GB (ดู generate-doc-thumbnail.ts): แปลงทีละงานทั้งเซิร์ฟเวอร์ งานที่มาซ้อน
 * รอคิว (คนกดดูกำลังรออยู่ ต่างจากรูปหน้าแรกที่ข้ามได้) คิวเต็ม/หน่วยความจำต่ำ = ตอบว่ายังไม่พร้อม
 * ไม่มี soffice/pdftoppm/pdfinfo (เช่นเครื่อง dev) = ตอบ unavailable หน้าเว็บให้ดาวน์โหลดแทน
 */
const MIN_FREE_MEM = 500 * 1024 * 1024;
const MAX_WAITERS = 8;
const SOFFICE_TIMEOUT = 60_000;
const PDF_TOOL_TIMEOUT = 15_000;
const FFMPEG_TIMEOUT = 5 * 60_000;
/** วิดีโอที่ยอมแปลงให้ใหญ่สุด — ใหญ่กว่านี้ให้ดาวน์โหลด */
const MAX_TRANSCODE_INPUT = 300 * 1024 * 1024;
/** ความกว้างรูปหน้าเอกสาร — พอให้ซูม 2 เท่าบนจอคอมแล้วยังคม (แบบแปลน) */
const PAGE_RENDER_WIDTH = "2000";

let busy = false;
const waiters: Array<() => void> = [];

async function withLock<T>(fn: () => Promise<T>): Promise<T | "busy"> {
  if (busy) {
    if (waiters.length >= MAX_WAITERS) return "busy";
    await new Promise<void>((resolve) => waiters.push(resolve));
  } else busy = true;
  try {
    if (freemem() < MIN_FREE_MEM) return "busy";
    return await fn();
  } finally {
    const next = waiters.shift();
    if (next) next();
    else busy = false;
  }
}

export type PreviewFail = "unavailable" | "busy" | "missing";

async function inTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "doc-preview-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** PDF ของไฟล์นี้ (PDF เอง หรือที่แปลงจาก Office แล้วเก็บไว้) */
async function pdfBytes(fileKey: string): Promise<Uint8Array | PreviewFail> {
  const ext = extOfName(fileKey);
  if (PDF_LIKE_EXTS.has(ext)) return (await readStoredBytes(fileKey)) ?? "missing";
  if (!OFFICE_PREVIEW_EXTS.has(ext)) return "unavailable";
  const cached = await readStoredBytes(previewPdfKey(fileKey));
  if (cached) return cached;
  const src = await readStoredBytes(fileKey);
  if (!src) return "missing";
  const out = await withLock(() =>
    inTemp(async (dir) => {
      const input = join(dir, `in.${ext}`);
      await writeFile(input, src);
      await run(
        "soffice",
        ["--headless", "--norestore", `-env:UserInstallation=${pathToFileURL(join(dir, "lo-profile")).href}`, "--convert-to", "pdf", "--outdir", dir, input],
        { timeout: SOFFICE_TIMEOUT, killSignal: "SIGKILL" }
      );
      return readFile(join(dir, "in.pdf"));
    })
  ).catch((err) => {
    console.error("[doc-preview] แปลง Office เป็น PDF ไม่สำเร็จ", err);
    return "unavailable" as const;
  });
  if (out === "busy" || out === "unavailable") return out;
  await putStoredFileAtKey(previewPdfKey(fileKey), out).catch((err) => console.error("[doc-preview] เก็บ PDF ไม่สำเร็จ", err));
  return new Uint8Array(out);
}

/** จำนวนหน้า — คืนไม่เกิน MAX_PREVIEW_PAGES พร้อมบอกว่าตัดไหม */
export async function previewInfo(fileKey: string): Promise<{ pages: number; total: number } | PreviewFail> {
  if (HEIC_EXTS.has(extOfName(fileKey))) return (await storedFileExists(fileKey)) ? { pages: 1, total: 1 } : "missing";
  const pdf = await pdfBytes(fileKey);
  if (typeof pdf === "string") return pdf;
  try {
    const total = await inTemp(async (dir) => {
      const p = join(dir, "in.pdf");
      await writeFile(p, pdf);
      const { stdout } = await run("pdfinfo", [p], { timeout: PDF_TOOL_TIMEOUT, killSignal: "SIGKILL" });
      const m = /^Pages:\s+(\d+)/m.exec(stdout);
      return m ? Number(m[1]) : 0;
    });
    if (!total) return "unavailable";
    return { pages: Math.min(total, MAX_PREVIEW_PAGES), total };
  } catch (err) {
    console.error("[doc-preview] อ่านจำนวนหน้าไม่สำเร็จ", err);
    return "unavailable";
  }
}

/** รูปหน้า n (เริ่ม 1) — มีแล้วใช้ของเดิม */
export async function previewPage(fileKey: string, page: number): Promise<Buffer | PreviewFail> {
  const key = previewPageKey(fileKey, page);
  if (await storedFileExists(key)) {
    const b = await readStoredBytes(key);
    if (b) return Buffer.from(b);
  }
  if (HEIC_EXTS.has(extOfName(fileKey))) return page === 1 ? heicPage(fileKey, key) : "missing";
  const pdf = await pdfBytes(fileKey);
  if (typeof pdf === "string") return pdf;
  const png = await withLock(() =>
    inTemp(async (dir) => {
      const p = join(dir, "in.pdf");
      await writeFile(p, pdf);
      await run("pdftoppm", ["-png", "-f", String(page), "-l", String(page), "-scale-to", PAGE_RENDER_WIDTH, p, join(dir, "page")], {
        timeout: PDF_TOOL_TIMEOUT,
        killSignal: "SIGKILL",
      });
      const f = (await readdir(dir)).find((x) => x.startsWith("page-") && x.endsWith(".png"));
      if (!f) throw new Error("pdftoppm ไม่ได้สร้างรูป");
      return readFile(join(dir, f));
    })
  ).catch((err) => {
    console.error("[doc-preview] สร้างรูปหน้าไม่สำเร็จ", err);
    return "unavailable" as const;
  });
  if (png === "busy" || png === "unavailable") return png;
  await putStoredFileAtKey(key, png).catch((err) => console.error("[doc-preview] เก็บรูปหน้าไม่สำเร็จ", err));
  return png;
}

/** รูป HEIC จาก iPhone → JPEG (เก็บที่ key ของหน้า 1 — route ดูชนิดจากเนื้อไฟล์) */
async function heicPage(fileKey: string, outKey: string): Promise<Buffer | PreviewFail> {
  const src = await readStoredBytes(fileKey);
  if (!src) return "missing";
  const jpg = await withLock(async () => {
    const { default: convert } = await import("heic-convert");
    return Buffer.from(await convert({ buffer: Buffer.from(src), format: "JPEG", quality: 0.85 }));
  }).catch((err) => {
    console.error("[doc-preview] แปลง HEIC ไม่สำเร็จ", err);
    return "unavailable" as const;
  });
  if (jpg === "busy" || jpg === "unavailable") return jpg;
  await putStoredFileAtKey(outKey, jpg).catch((err) => console.error("[doc-preview] เก็บรูป HEIC ไม่สำเร็จ", err));
  return jpg;
}

/** รายชื่อไฟล์ในไฟล์บีบอัด — zip อ่านสารบัญเอง ชนิดอื่น (rar 7z tar gz) ใช้ 7-Zip แบบ wasm ไม่ต้องลงโปรแกรม */
export async function listArchive(fileKey: string, maxEntries = 2000): Promise<ZipListing | PreviewFail> {
  const bytes = await readStoredBytes(fileKey);
  if (!bytes) return "missing";
  if (ZIP_EXTS.has(extOfName(fileKey))) {
    const z = listZip(bytes, maxEntries);
    if (z) return z;
  }
  const out = await withLock(() => list7z(bytes, extOfName(fileKey) || "bin")).catch((err) => {
    console.error("[doc-preview] อ่านไฟล์บีบอัดไม่สำเร็จ", err);
    return "unavailable" as const;
  });
  if (out === "busy" || out === "unavailable") return out;
  if (!out.length) return "unavailable";
  return { entries: out.slice(0, maxEntries), total: out.length };
}

type SevenZipInstance = {
  FS: { writeFile(path: string, data: Uint8Array): void; readFile(path: string): Uint8Array; readdir(path: string): string[] };
  callMain(args: string[]): number;
};

/** 7-Zip แบบ wasm หนึ่งรอบคำสั่ง (callMain เรียกได้ครั้งเดียวต่อตัว จึงสร้างใหม่ทุกครั้ง) */
async function sevenZip(print: (l: string) => void = () => {}): Promise<SevenZipInstance> {
  const { default: SevenZip } = (await import("7z-wasm")) as unknown as {
    default: (o: { print: (s: string) => void; printErr: (s: string) => void }) => Promise<SevenZipInstance>;
  };
  return SevenZip({ print, printErr: () => {} });
}

async function list7z(bytes: Uint8Array, ext: string): Promise<ZipListing["entries"]> {
  const lines: string[] = [];
  const sz = await sevenZip((l) => lines.push(l));
  const name = `/in.${ext}`;
  sz.FS.writeFile(name, bytes);
  sz.callMain(["l", "-slt", "-sccUTF-8", "-p-", name]);
  const entries = parse7zList(lines);
  // .tar.gz / .tgz / .tar.bz2: ชั้นนอกมีไฟล์ tar ไฟล์เดียว → แตกชั้นนอกแล้วอ่านรายชื่อใน tar
  if (["gz", "tgz", "bz2", "xz"].includes(ext) && entries.length === 1 && !entries[0]!.dir) {
    const ex = await sevenZip();
    ex.FS.writeFile(name, bytes);
    ex.callMain(["x", "-y", "-o/x", name]);
    const inner = ex.FS.readdir("/x").find((f) => f !== "." && f !== "..");
    if (inner) {
      const innerLines: string[] = [];
      const ls = await sevenZip((l) => innerLines.push(l));
      ls.FS.writeFile("/inner.tar", ex.FS.readFile(`/x/${inner}`));
      ls.callMain(["l", "-slt", "-sccUTF-8", "-ttar", "/inner.tar"]);
      const tarEntries = parse7zList(innerLines);
      if (tarEntries.length) return tarEntries;
    }
  }
  return entries;
}

let ffmpegOk: boolean | null = null;
async function hasFfmpeg(): Promise<boolean> {
  if (ffmpegOk === null) ffmpegOk = await run("ffmpeg", ["-version"], { timeout: 5000 }).then(() => true, () => false);
  return ffmpegOk;
}

/** วิดีโอที่เบราว์เซอร์เล่นไม่ได้ (HEVC จาก iPhone, avi, wmv, mkv) → MP4 H.264 กว้างไม่เกิน 1280 เก็บไว้ใช้ซ้ำ */
export async function previewVideo(fileKey: string): Promise<Uint8Array | PreviewFail> {
  const cached = await readStoredBytes(previewVideoKey(fileKey));
  if (cached) return cached;
  if (!(await hasFfmpeg())) return "unavailable";
  const src = await readStoredBytes(fileKey);
  if (!src) return "missing";
  if (src.byteLength > MAX_TRANSCODE_INPUT) return "unavailable";
  const ext = extOfName(fileKey) || "bin";
  const out = await withLock(() =>
    inTemp(async (dir) => {
      const input = join(dir, `in.${ext}`);
      const output = join(dir, "out.mp4");
      await writeFile(input, src);
      await run(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
          "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-threads", "2", output],
        { timeout: FFMPEG_TIMEOUT, killSignal: "SIGKILL" }
      );
      return readFile(output);
    })
  ).catch((err) => {
    console.error("[doc-preview] แปลงวิดีโอไม่สำเร็จ", err);
    return "unavailable" as const;
  });
  if (out === "busy" || out === "unavailable") return out;
  await putStoredFileAtKey(previewVideoKey(fileKey), out).catch((err) => console.error("[doc-preview] เก็บวิดีโอไม่สำเร็จ", err));
  return new Uint8Array(out);
}

import { writeFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  free: 0,
  running: 0,
  maxRunning: 0,
  calls: [] as string[],
  /** ปล่อยงานที่ค้างอยู่ — ให้เทสต์คุมได้ว่างานแรกยังวิ่งตอนงานถัดไปเข้ามา */
  gates: [] as Array<() => void>,
  /** ค่า --convert-to ของ soffice ทุกครั้งที่เรียก */
  targets: [] as string[],
  sofficeError: null as ((target: string) => Error | null) | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/run-soffice", async (orig) => ({
  ...(await orig<typeof import("@/lib/run-soffice")>()),
  runSoffice: (args: string[]) =>
    new Promise<void>((resolve, reject) => {
      const target = args[args.indexOf("--convert-to") + 1]!;
      h.calls.push("soffice");
      h.targets.push(target);
      h.running++;
      h.maxRunning = Math.max(h.maxRunning, h.running);
      h.gates.push(() => {
        const err = h.sofficeError?.(target);
        const out = `${args[args.indexOf("--outdir") + 1]}/in.pdf`;
        void (err ? Promise.resolve() : writeFile(out, "%PDF")).then(() => {
          h.running--;
          if (err) reject(err);
          else resolve();
        });
      });
    }),
}));

vi.mock("node:os", async (orig) => ({
  ...(await orig<typeof import("node:os")>()),
  freemem: () => h.free,
}));

vi.mock("node:child_process", async (orig) => ({
  ...(await orig<typeof import("node:child_process")>()),
  execFile: (cmd: string, args: string[], _opts: unknown, cb: (err: Error | null) => void) => {
    h.calls.push(cmd);
    h.running++;
    h.maxRunning = Math.max(h.maxRunning, h.running);
    h.gates.push(() => {
      const finish = () => {
        h.running--;
        cb(null);
      };
      if (cmd === "pdftoppm") void writeFile(`${args[args.length - 1]}-1.png`, "PNG").then(finish);
      else finish();
    });
  },
}));

import { runInProcessGroup, SofficeTimeoutError } from "@/lib/run-soffice";

import { generateDocThumbnail } from "../generate-doc-thumbnail";

const MB = 1024 * 1024;
const pdf = new Uint8Array([1]);

/** รอจนมีงานค้างที่ execFile แล้วปล่อยตัวแรก */
async function releaseNext() {
  await vi.waitFor(() => expect(h.gates.length).toBeGreaterThan(0));
  h.gates.shift()!();
}

describe("generateDocThumbnail", () => {
  beforeEach(() => {
    h.free = 4096 * MB;
    h.running = 0;
    h.maxRunning = 0;
    h.calls = [];
    h.gates = [];
    h.targets = [];
    h.sofficeError = null;
  });

  it("แรมต่ำกว่า 600MB ข้ามทั้ง PDF และ office เหมือนเดิม", async () => {
    h.free = 300 * MB;
    expect(await generateDocThumbnail(pdf, "pdf")).toBeNull();
    expect(await generateDocThumbnail(pdf, "docx")).toBeNull();
    expect(h.calls).toEqual([]);
  });

  it("PDF สองไฟล์พร้อมกันได้รูปทั้งคู่ และทำทีละงาน", async () => {
    const jobs = [generateDocThumbnail(pdf, "pdf"), generateDocThumbnail(pdf, "pdf")];
    await releaseNext();
    await releaseNext();
    const out = await Promise.all(jobs);
    expect(out.map((b) => b?.toString())).toEqual(["PNG", "PNG"]);
    expect(h.maxRunning).toBe(1);
  });

  it("office ที่มาตอนติดงานอื่นต่อคิว แล้วได้รูป", async () => {
    const jobs = [generateDocThumbnail(pdf, "pdf"), generateDocThumbnail(pdf, "docx")];
    for (let i = 0; i < 3; i++) await releaseNext(); // pdftoppm, soffice, pdftoppm
    expect((await Promise.all(jobs)).map((x) => x?.toString())).toEqual(["PNG", "PNG"]);
    expect(h.calls).toEqual(["pdftoppm", "soffice", "pdftoppm"]);
    expect(h.maxRunning).toBe(1);
  });

  it("office รอเกิน 30 วิ ข้าม และไม่ค้างอยู่ในคิว", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const first = generateDocThumbnail(pdf, "pdf");
      const office = generateDocThumbnail(pdf, "docx");
      await vi.advanceTimersByTimeAsync(31_000);
      expect(await office).toBeNull();
      vi.useRealTimers();
      await releaseNext();
      await first;
      expect(h.calls).toEqual(["pdftoppm"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["docx", "writer_pdf_Export"],
    ["xlsx", "calc_pdf_Export"],
    ["pptx", "impress_pdf_Export"],
  ])("%s ส่งออกเฉพาะหน้าแรก", async (ext, filter) => {
    const job = generateDocThumbnail(pdf, ext);
    await releaseNext();
    await releaseNext();
    expect((await job)?.toString()).toBe("PNG");
    expect(h.targets).toEqual([`pdf:${filter}:{"PageRange":{"type":"string","value":"1"}}`]);
  });

  it("LibreOffice ไม่รับตัวเลือกหน้าแรก ลองแบบเดิม", async () => {
    h.sofficeError = (t) => (t === "pdf" ? null : new Error("bad filter"));
    const job = generateDocThumbnail(pdf, "docx");
    for (let i = 0; i < 3; i++) await releaseNext();
    expect((await job)?.toString()).toBe("PNG");
    expect(h.targets.at(-1)).toBe("pdf");
  });

  it("soffice หมดเวลา ไม่ลองซ้ำ", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    h.sofficeError = () => new SofficeTimeoutError("soffice", 25_000);
    const job = generateDocThumbnail(pdf, "xlsx");
    await releaseNext();
    expect(await job).toBeNull();
    expect(h.targets).toHaveLength(1);
    quiet.mockRestore();
  });

  it("คิว PDF เต็มแล้วตัวถัดไปข้าม และคิวว่างแล้วเริ่มงานใหม่ได้", async () => {
    const jobs = Array.from({ length: 11 }, () => generateDocThumbnail(pdf, "pdf")); // 1 ทำอยู่ + 10 รอ
    expect(await generateDocThumbnail(pdf, "pdf")).toBeNull();
    for (let i = 0; i < jobs.length; i++) await releaseNext();
    expect((await Promise.all(jobs)).every((b) => b?.toString() === "PNG")).toBe(true);
    // คิวว่างแล้ว ต้องเริ่มงานใหม่ได้ทันที
    const again = generateDocThumbnail(pdf, "pdf");
    await releaseNext();
    expect((await again)?.toString()).toBe("PNG");
  });
});

describe("runInProcessGroup", () => {
  it("หมดเวลาแล้ว reject", async () => {
    await expect(runInProcessGroup(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], 400)).rejects.toThrow(
      SofficeTimeoutError
    );
  });

  it.skipIf(process.platform === "win32")("หมดเวลาแล้วลูกที่ตัวหุ้มแตกออกไปตายด้วย", async () => {
    const { mkdtempSync, readFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const pidFile = `${mkdtempSync(`${tmpdir()}/pgkill-`)}/pid`;
    await expect(runInProcessGroup("sh", ["-c", `sleep 60 & echo $! > ${pidFile}; wait`], 800)).rejects.toThrow();
    const pid = Number(readFileSync(pidFile, "utf8"));
    await new Promise((r) => setTimeout(r, 300));
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

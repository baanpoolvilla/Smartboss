import "server-only";
import { spawn } from "node:child_process";

/**
 * รันโปรแกรมแล้วรอจนจบ หมดเวลาจะฆ่า **ทั้งกลุ่ม process** ไม่ใช่แค่ตัวแรก
 *
 * `soffice` เป็นตัวหุ้มที่แตกลูก `soffice.bin` ออกไปทำงานจริง — `execFile({ timeout })` ฆ่าได้แค่
 * ตัวหุ้ม ลูกจะกลายเป็นกำพร้าแล้วกิน CPU ต่อได้อีกเป็นสิบนาทีจนเว็บค้าง (prod 16 ธ.ค. 2026)
 * จึงเปิดเป็นกลุ่มของตัวเอง (detached) แล้วฆ่าด้วย pid ติดลบ
 */
export function runInProcessGroup(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  const grouped = process.platform !== "win32";
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { detached: grouped, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    child.stderr?.on("data", (d: Buffer) => {
      if (stderr.length < 2000) stderr += d.toString();
    });
    const killAll = () => {
      try {
        if (grouped && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // จบไปแล้วทั้งกลุ่ม
      }
    };
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // ตัวหุ้มจบแล้วแต่ลูกอาจยังอยู่ — เก็บให้หมดทุกทาง
      if (child.pid) killAll();
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => finish(new SofficeTimeoutError(cmd, timeoutMs)), timeoutMs);
    child.once("error", (err) => finish(err));
    child.once("exit", (code, signal) =>
      finish(code === 0 ? undefined : new Error(`${cmd} จบด้วย ${signal ?? `code ${code}`} ${stderr.trim()}`))
    );
  });
}

export class SofficeTimeoutError extends Error {
  constructor(cmd: string, ms: number) {
    super(`${cmd} ใช้เวลาเกิน ${Math.round(ms / 1000)} วินาที — ปิดทั้งกลุ่มแล้ว`);
  }
}

/** บน prod (Linux) ลดลำดับ CPU ของการแปลงไฟล์ ให้หน้าเว็บได้ CPU ก่อน */
export function runSoffice(args: string[], timeoutMs: number): Promise<void> {
  return process.platform === "linux"
    ? runInProcessGroup("nice", ["-n", "10", "soffice", ...args], timeoutMs)
    : runInProcessGroup("soffice", args, timeoutMs);
}

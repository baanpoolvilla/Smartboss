import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * รูปย่อของฟีดที่แปลงแล้ว เก็บลงดิสก์ของเครื่องเว็บ — เดิมจำในหน่วยความจำ 300 รูป ดีพอย/รีสตาร์ตทีต้องแปลงใหม่หมด
 * ดีพอย 9 ครั้งใน 1.5 วันทำให้ต้องแปลงรูปเดิมซ้ำ 189 ครั้ง (log 27/12/2569)
 * เป็นแค่แคช: ลบทั้งโฟลเดอร์ได้ทุกเมื่อ · อ่าน/เขียนไม่ได้ = แปลงใหม่เหมือนเดิม · ไฟล์ต้นฉบับไม่ถูกแตะ
 * ชื่อไฟล์คือแฮชของ key (key ของไฟล์อัปโหลดสุ่มใหม่ทุกครั้ง ไม่มีการเขียนทับ)
 */
const dir = () => process.env.FEED_THUMB_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), ".thumb-cache");
const fileOf = (key: string) => path.join(dir(), `${createHash("sha256").update(key).digest("hex")}.webp`);

export async function readThumb(key: string): Promise<Buffer | undefined> {
  try {
    const data = await fs.readFile(fileOf(key));
    return data.length ? data : undefined;
  } catch {
    return undefined;
  }
}

export async function writeThumb(key: string, data: Buffer): Promise<void> {
  const full = fileOf(key);
  // เขียนลงชื่อชั่วคราวก่อน — คนที่อ่านพร้อมกันต้องไม่ได้รูปครึ่งใบ
  const tmp = `${full}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, full);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    console.warn("[thumb-disk] เก็บรูปย่อไม่สำเร็จ", error);
  }
}

export async function removeThumb(key: string): Promise<void> {
  await fs.rm(fileOf(key), { force: true }).catch(() => {});
}

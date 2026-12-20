import { createHmac } from "node:crypto";

/**
 * API กลางของหน้าเว็บรับเฉพาะคำขอจากเซิร์ฟเวอร์ของเว็บเอง — ข้อมูลบางหน้ามีค่าลับ (เช่น token ของ LINE)
 * ที่เดิมไม่เคยส่งถึงเบราว์เซอร์ จึงต้องแนบรหัสที่คำนวณจาก JWT_SECRET นอกเหนือจาก cookie ของผู้ใช้
 *
 * แนะนำ: เมื่อมีแอปมือถือหรือระบบอื่นต้องใช้ ให้ทำ API สาธารณะแยกที่เลือกส่งเฉพาะข้อมูลที่ควรเห็น
 */
export const INTERNAL_HEADER = "x-sb-internal";

export const internalKey = () => createHmac("sha256", process.env.JWT_SECRET ?? "").update("data-api").digest("hex");

export const apiReadEnabled = (env: Record<string, string | undefined> = process.env) => env.WEB_READS_VIA_API === "1";

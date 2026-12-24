import "server-only";
import nodemailer from "nodemailer";
import { hasNoEmail } from "@/lib/no-email";

/**
 * ส่งอีเมล (รหัสยืนยันสมัครใช้งาน / ลืมรหัสผ่าน / คำเชิญเข้าบริษัท) — 13/12/2569
 * ตั้งค่าด้วย env: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_SECURE ("true" = พอร์ต 465), MAIL_FROM
 * ยังไม่ได้ตั้ง:
 *  - เครื่อง dev: ไม่ส่งจริง พิมพ์ลง console และคืน preview ให้หน้าจอโชว์รหัส/ลิงก์ (ทดสอบได้โดยไม่มีอีเมล)
 *  - production: คืน sent=false → หน้าจอบอกให้ติดต่อผู้ดูแล (คำเชิญแบบลิงก์ยังใช้ได้)
 */
export function mailConfigured(): boolean {
  return !!process.env.SMTP_HOST && !!process.env.MAIL_FROM;
}

export const isDevMail = () => !mailConfigured() && process.env.NODE_ENV !== "production";

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function getTransport(): ReturnType<typeof nodemailer.createTransport> {
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
  });
  return transport;
}

export interface MailResult {
  sent: boolean;
  /** เครื่อง dev ที่ยังไม่ตั้ง SMTP: ข้อความที่จะส่ง (ให้หน้าจอโชว์แทน) */
  devPreview?: string;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** อีเมลแบบเรียบ ๆ ภาษาไทย: หัวเรื่อง ย่อหน้า และ (ถ้ามี) รหัสตัวใหญ่หรือปุ่มลิงก์ */
export async function sendMail(input: { to: string; subject: string; lines: string[]; code?: string; link?: { url: string; label: string } }): Promise<MailResult> {
  if (hasNoEmail(input.to)) return { sent: false };
  const text = [...input.lines, ...(input.code ? [`รหัส: ${input.code}`] : []), ...(input.link ? [`${input.link.label}: ${input.link.url}`] : []), "", "SmartBoss"].join("\n");
  if (!mailConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      console.log(`[mail:dev] to=${input.to} subject=${input.subject}\n${text}`);
      return { sent: false, devPreview: input.code ?? input.link?.url ?? text };
    }
    console.error("[mail] SMTP not configured — cannot send", input.subject);
    return { sent: false };
  }
  const html = `<div style="font-family:Tahoma,sans-serif;font-size:15px;color:#1b2537;max-width:520px">${input.lines
    .map((l) => `<p>${escape(l)}</p>`)
    .join("")}${input.code ? `<p style="font-size:30px;font-weight:700;letter-spacing:6px">${escape(input.code)}</p>` : ""}${
    input.link ? `<p><a href="${escape(input.link.url)}" style="display:inline-block;background:#1e3a6e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${escape(input.link.label)}</a></p><p style="font-size:12px;color:#566479">${escape(input.link.url)}</p>` : ""
  }<p style="color:#566479;font-size:12px">SmartBoss</p></div>`;
  try {
    await getTransport().sendMail({ from: process.env.MAIL_FROM, to: input.to, subject: input.subject, text, html });
    return { sent: true };
  } catch (err) {
    console.error("[mail] send failed", err);
    return { sent: false };
  }
}

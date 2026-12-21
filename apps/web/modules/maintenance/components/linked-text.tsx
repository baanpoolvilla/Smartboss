"use client";

import { linkify } from "@/modules/chat/components/message-text";

/** ข้อความล้วนที่ลิงก์กดเปิดได้ (แท็บใหม่) — ใช้กับรายละเอียดใบงาน */
export function LinkedText({ text }: { text: string }) {
  return <>{linkify(text, "d")}</>;
}

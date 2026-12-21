"use client";

import { Fragment, type ReactNode } from "react";
import type { ChatUser } from "../types";
import { DEPT_MENTION_PREFIX } from "../constants";
import { displayUrl } from "../lib/display-url";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";

const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** แยกลิงก์ให้กดได้ */
export function linkify(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push(text.slice(last, i));
    out.push(
      <a
        key={`${keyPrefix}-${i}`}
        href={m[0]}
        target="_blank"
        rel="noreferrer noopener"
        title={m[0]}
        className="break-all text-(--chat-mention) underline underline-offset-2"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ย่อลิงก์ยาว — href ยังเป็นลิงก์เต็ม (ชี้ค้างเห็นเต็ม · คัดลอกข้อความยังได้ลิงก์เต็มจากเมนู) */}
        {displayUrl(m[0])}
      </a>
    );
    last = i + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * เนื้อข้อความ — ลิงก์กดได้ และ @ชื่อ ของคนที่ถูกแท็กเป็นสีเด่น (ชื่อเราเองเด่นกว่าคนอื่น)
 * ไม่แปลง HTML ใด ๆ — ข้อความเป็นตัวอักษรล้วน ปลอดภัยจากการฝังสคริปต์
 */
export function MessageText({
  body: rawBody,
  mentions,
  users,
  meId,
}: {
  body: string;
  mentions: string[];
  users: Record<string, ChatUser>;
  meId: string;
}) {
  // สระ/วรรณยุกต์ซ้อนผิดปกติ (เช่น ไม้โทนำหน้าข้อความหลายสิบตัว) ซ้อนเป็นแท่งพุ่งทับข้อความอื่น — จัดก่อนแสดง
  const body = tidyThaiMarks(rawBody);
  const myDept = users[meId]?.departmentId ?? null;
  const names = mentions
    .map((id) => {
      if (id === "all") return { id, name: "ทุกคน" };
      if (id.startsWith(DEPT_MENTION_PREFIX)) {
        // ชื่อแผนกหาจากคนในรายชื่อที่อยู่แผนกนั้น — ไม่ต้องโหลดรายชื่อแผนกแยก
        const deptId = id.slice(DEPT_MENTION_PREFIX.length);
        const name = Object.values(users).find((u) => u.departmentId === deptId)?.departmentName;
        return name ? { id: deptId === myDept ? meId : id, name } : null;
      }
      return users[id] ? { id, name: users[id]!.name } : null;
    })
    .filter((x): x is { id: string; name: string } => Boolean(x))
    .sort((a, b) => b.name.length - a.name.length);

  if (names.length === 0) return <>{linkify(body, "t")}</>;

  const re = new RegExp(`@(${names.map((n) => escapeRe(n.name)).join("|")})`, "g");
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of body.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) parts.push(<Fragment key={`s${i}`}>{linkify(body.slice(last, i), `l${i}`)}</Fragment>);
    const target = names.find((n) => n.name === m[1]);
    const isMe = target?.id === meId || target?.id === "all";
    parts.push(
      <span
        key={`m${i}`}
        className={isMe ? "rounded bg-(--chat-mention)/15 px-0.5 font-semibold text-(--chat-mention)" : "font-semibold text-(--chat-mention)"}
      >
        {m[0]}
      </span>
    );
    last = i + m[0].length;
  }
  if (last < body.length) parts.push(<Fragment key="end">{linkify(body.slice(last), "e")}</Fragment>);
  return <>{parts}</>;
}

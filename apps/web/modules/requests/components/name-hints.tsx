"use client";

import { useTranslations } from "next-intl";

/**
 * ใต้ช่อง "พิมพ์ชื่อคนที่ยังไม่มีในระบบ" (ผู้ใช้ 2/12/2569):
 *  - เสนอชื่อที่เคยพิมพ์ไว้ — กันชื่อเดียวกันแยกเป็น 2 คนในหน้าสรุปรายคน
 *  - เตือนถ้าชื่อตรงกับคนที่มีในระบบแล้ว — ให้เลือกจากรายชื่อแทน (จะได้เข้าบัญชีค่าแรง/เงินเดือนของคนนั้น)
 */
export interface TypedName {
  name: string;
  kind: "worker" | "staff" | "vendor";
  count: number;
}

const norm = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
// ชื่อในระบบมักมีวงเล็บต่อท้าย เช่น "ม่อง (คนงาน)" — เทียบเฉพาะส่วนหน้าวงเล็บด้วย
const core = (s: string) => norm(s.replace(/\(.*?\)/g, " "));

export function NameHints({
  value,
  typed,
  people,
  onPickTyped,
  onPickPerson,
}: {
  value: string;
  typed: TypedName[];
  people: { userId: string; name: string; isWorker: boolean }[];
  onPickTyped: (t: TypedName) => void;
  onPickPerson: (userId: string) => void;
}) {
  const tx = useTranslations("req");
  const q = core(value);
  if (q.length < 2) return null;
  const sameTyped = typed.filter((t) => norm(t.name) !== norm(value) && (core(t.name).includes(q) || q.includes(core(t.name)))).slice(0, 5);
  const inSystem = people.filter((p) => {
    const c = core(p.name);
    return c.length >= 2 && (c === q || c.includes(q) || q.includes(c));
  }).slice(0, 3);
  if (sameTyped.length === 0 && inSystem.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      {inSystem.map((p) => (
        <div key={p.userId} className="flex flex-wrap items-center gap-2 rounded-(--radius) border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          <span>{tx.raw("k1324")}<b>{p.name}</b> ({p.isWorker ? tx.raw("k1325") : tx.raw("k1326")}{tx.raw("k1327")}</span>
          <button type="button" onClick={() => onPickPerson(p.userId)} className="rounded-full bg-(--brand-navy) px-2.5 py-0.5 font-semibold text-white">{tx.raw("k1328")}</button>
        </div>
      ))}
      {sameTyped.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-(--ink-soft)">
          <span>{tx.raw("k1329")}</span>
          {sameTyped.map((t) => (
            <button key={t.name} type="button" onClick={() => onPickTyped(t)} className="rounded-full border border-(--line) bg-(--bg) px-2.5 py-0.5 text-(--ink) hover:bg-(--bg-soft)">
              {t.name} <span className="text-(--ink-soft)">· {t.kind === "worker" ? tx.raw("k1330") : tx.raw("k1331")} · {t.count}{tx.raw("k1332")}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

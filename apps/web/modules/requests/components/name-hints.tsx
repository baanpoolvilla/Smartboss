"use client";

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
          <span>
            มี <b>{p.name}</b> ({p.isWorker ? "คนงาน" : "พนักงาน"}) ในระบบแล้ว — ถ้าเป็นคนเดียวกันให้เลือกจากรายชื่อ จะได้คิด +/− เข้าบัญชีของคนนั้น
          </span>
          <button type="button" onClick={() => onPickPerson(p.userId)} className="rounded-full bg-(--brand-navy) px-2.5 py-0.5 font-semibold text-white">
            ใช้ชื่อในระบบ
          </button>
        </div>
      ))}
      {sameTyped.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-(--ink-soft)">
          <span>เคยพิมพ์ไว้:</span>
          {sameTyped.map((t) => (
            <button key={t.name} type="button" onClick={() => onPickTyped(t)} className="rounded-full border border-(--line) bg-(--bg) px-2.5 py-0.5 text-(--ink) hover:bg-(--bg-soft)">
              {t.name} <span className="text-(--ink-soft)">· {t.kind === "worker" ? "คนงาน" : "พนักงาน"} · {t.count} ใบ</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

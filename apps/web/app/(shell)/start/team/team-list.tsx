"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { DateSelects } from "@/components/date-selects";
import { addToClockAction, confirmTeamAction, savePersonAction } from "../setup-actions";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";
import { useOnboardingTranslate } from "@/lib/onboarding/use-translate";

const input = "h-11 w-full min-w-0 rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-base text-(--ink) sm:text-sm";

interface Person {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  departmentId: string;
  /** ตำแหน่งหัวหน้า + แผนกที่ตั้งให้ดูแลแล้ว */
  lead: boolean;
  headOf: string[];
  hiredOn: string;
  registered: boolean;
  left: boolean;
  clock: boolean;
  checked: boolean;
  me: boolean;
  owner: boolean;
}
export interface TeamData {
  ready: boolean;
  workplaceDone: boolean;
  departments: { id: string; name: string }[];
  people: Person[];
}

const thDate = (ymd: string, en: boolean) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const NET = "บันทึกไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่";

function EditPerson({ person, departments, headOfDept, onClose }: { person: Person; departments: TeamData["departments"]; headOfDept: Map<string, Person>; onClose: () => void }) {
  const tx = useOfficeUiTx();
  const router = useRouter();
  const [f, setF] = useState({ firstName: person.firstName, lastName: person.lastName, departmentId: person.departmentId, hiredOn: person.hiredOn, heads: person.headOf.length > 0 || !person.checked });
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const other = headOfDept.get(f.departmentId);
  const taken = other && other.id !== person.id ? other : null;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      try {
        const res = await savePersonAction({ userId: person.id, ...f, heads: person.lead ? f.heads && !taken : undefined });
        if (!res.ok) return void setError(res.error);
        toast.success(tx.raw("k156"));
        router.refresh();
        onClose();
      } catch {
        setError(NET);
      }
    });
  };
  return (
    <form onSubmit={save} data-save-toast="off" className="mt-3 grid gap-3" data-testid="team-edit-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-(--ink-soft)">{tx.raw("k271")}<input value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} required className={input} data-testid="team-first" />
        </label>
        <label className="grid gap-1 text-sm text-(--ink-soft)">{tx.raw("k272")}<input value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} required className={input} data-testid="team-last" />
        </label>
      </div>
      <label className="grid gap-1 text-sm text-(--ink-soft)">{tx.raw("k109")}<select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })} className={input} data-testid="team-dept">
          <option value="">{tx.raw("k273")}</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      {person.lead && (
        <label className="flex min-h-11 items-center gap-2.5 text-sm text-(--ink)">
          <input type="checkbox" checked={f.heads && !!f.departmentId && !taken} disabled={!f.departmentId || !!taken} onChange={(e) => setF({ ...f, heads: e.target.checked })} className="h-5 w-5 accent-(--brand-navy)" data-testid="team-heads" />
          <span>{taken ? tx("k274", { p0: String(taken.firstName) }) : tx.raw("k275")}</span>
        </label>
      )}
      <DateSelects label={tx.raw("k276")} value={f.hiredOn} onChange={(hiredOn) => setF((v) => ({ ...v, hiredOn }))} text={{ day: tx.raw("k150"), month: tx.raw("k277"), year: tx.raw("k278") }} testid="team-hired" />
      {error && <p role="alert" className="m-0 text-sm text-red-600" data-testid="team-error">{errorText(error)}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} className="h-11" data-testid="team-save">
          {busy ? tx.raw("k279") : tx.raw("k26")}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose} className="h-11">{tx.raw("k280")}</Button>
      </div>
    </form>
  );
}

export function TeamList({ data }: { data: TeamData }) {
  const tx = useOfficeUiTx();
  const tr = useOnboardingTranslate();
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const dept = new Map(data.departments.map((d) => [d.id, d.name]));
  // แผนกละคน: คนที่เป็นอยู่แล้วก่อน แล้วจึงคนแรกที่รอยืนยัน (ลำดับเดียวกับตอนบันทึก)
  const headOfDept = new Map(data.people.flatMap((p) => p.headOf.map((d) => [d, p] as const)));
  const nextHead = new Map(headOfDept);
  for (const p of data.people) if (p.lead && p.registered && !p.owner && !p.checked && p.departmentId && p.headOf.length === 0 && !nextHead.has(p.departmentId)) nextHead.set(p.departmentId, p);
  // เจ้าของไม่ต้องยืนยันตัวเอง
  const waiting = data.people.filter((p) => p.registered && !p.checked && !p.owner);
  const act = (run: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      setError(null);
      try {
        const res = await run();
        if (!res.ok) return void setError(res.error);
        toast.success(done);
        router.refresh();
      } catch {
        setError(NET);
      }
    });

  return (
    <div className="flex flex-col gap-4">
      {data.people.length < 2 ? (
        <p className="m-0 text-sm text-(--ink-soft)" data-testid="team-empty">{tx.raw("k281")}{" "}
          <Link href="/start/invite" className="font-medium text-(--brand-navy) underline">{tx.raw("k282")}</Link>
        </p>
      ) : (
        <p className="m-0 text-sm text-(--ink-soft)">{tx.raw("k283")}</p>
      )}
      {!data.ready && <p role="alert" className="m-0 text-sm text-red-600">{tx.raw("k284")}</p>}
      {!data.workplaceDone && (
        <p className="m-0 text-sm text-(--tone-warn)">{tx.raw("k285")}{" "}
          <Link href="/start/workplace" className="font-medium underline">{tx.raw("k286")}</Link>
        </p>
      )}
      <ul className="m-0 flex list-none flex-col divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) p-0" data-testid="team-list">
        {data.people.map((p) => (
          <li key={p.id} className="p-4 sm:px-6" data-testid="team-row">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-sm font-semibold break-words text-(--ink)">
                  {p.firstName} {p.lastName || <span className="font-normal text-(--tone-warn)">{tx.raw("k287")}</span>}
                  {p.me && <span className="font-normal text-(--ink-soft)">{tx.raw("k288")}</span>}
                </p>
                <p className="m-0 mt-0.5 text-sm text-(--ink-soft)">
                  {[tr ? tr(p.role) : p.role, dept.get(p.departmentId) ?? tx.raw("k273")].filter(Boolean).join(" · ")}
                </p>
                <p className="m-0 mt-0.5 text-sm text-(--ink-soft)">
                  {p.registered ? tx("k289", { p0: String(thDate(p.hiredOn, tx.en)) }) : p.left ? tx.raw("k290") : p.clock ? tx.raw("k291") : tx.raw("k292")}
                </p>
                {p.lead && (
                  <p className={`m-0 mt-0.5 text-sm ${p.headOf.length === 0 && nextHead.get(p.departmentId)?.id !== p.id ? "text-(--tone-warn)" : "text-(--ink-soft)"}`} data-testid="team-lead-note">
                    {p.headOf.length > 0
                      ? tx("k293", { p0: String(p.headOf.map((d) => dept.get(d)).filter(Boolean).join(", ")) })
                      : nextHead.get(p.departmentId)?.id === p.id
                        ? tx("k294", { p0: String(dept.get(p.departmentId)) })
                        : nextHead.has(p.departmentId)
                          ? tx("k295", { p0: String(nextHead.get(p.departmentId)!.firstName) })
                          : tx.raw("k296")}
                  </p>
                )}
              </div>
              {p.checked && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400" data-testid="team-checked">
                  <Check className="h-4 w-4" aria-hidden />{tx.raw("k297")}</span>
              )}
              {p.registered && editing !== p.id && (
                <button type="button" onClick={() => setEditing(p.id)} aria-label={tx("k298", { p0: String(p.firstName) })} data-testid="team-edit" className="min-h-9 shrink-0 cursor-pointer rounded-(--radius) border border-(--line) px-3 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k299")}</button>
              )}
              {!p.registered && !p.left && !p.clock && (
                <button type="button" disabled={busy} onClick={() => act(() => addToClockAction(p.id), tx.raw("k300"))} data-testid="team-add-clock" className="min-h-9 shrink-0 cursor-pointer rounded-(--radius) border border-(--line) px-3 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)">{tx.raw("k301")}</button>
              )}
            </div>
            {editing === p.id && <EditPerson person={p} departments={data.departments} headOfDept={headOfDept} onClose={() => setEditing(null)} />}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="m-0 text-sm text-red-600">{errorText(error)}</p>}
      {waiting.length > 0 && (
        <Button type="button" disabled={busy || editing !== null} onClick={() => act(() => confirmTeamAction(waiting.map((p) => p.id)), tx.raw("k302"))} className="h-12 w-full text-base sm:w-auto sm:self-start sm:px-8" data-testid="team-confirm">
          {busy ? tx.raw("k279") : waiting.length === 1 ? tx.raw("k303") : tx("k304", { p0: String(waiting.length) })}
        </Button>
      )}
    </div>
  );
}

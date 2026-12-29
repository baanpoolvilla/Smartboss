"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/modules/report_task/components/ui/dialog";
import { whenHistorySettled } from "@/lib/back-to-close";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { minutesToHm } from "../lib/types";
import { addWorkerAction, finishWorkerAction } from "../worker-actions";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";
import { errorText } from "@/lib/error-text";

const field = "min-h-11 w-full rounded-xl border border-(--line) bg-(--bg) px-3 text-base text-(--ink)";
const OWN = "own";

export interface AddWorkerProps {
  departments: { id: string; name: string }[];
  places: { id: string; name: string }[];
  /** สถานที่ที่กำลังดูอยู่ — เลือกไว้ให้เลย */
  placeId: string;
  shifts: { id: string; name: string; start: number; end: number }[];
  today: string;
  canPay: boolean;
  /** บันทึกชื่อไว้แล้วแต่ขึ้นทะเบียนไม่สำเร็จ */
  unfinished: { userId: string; name: string }[];
}

/** หัวหน้าเพิ่มคนงานให้ ไม่ต้องมีอีเมล (23/12/2569) */
export function AddWorker(props: AddWorkerProps) {
  const tx = usePayUiTx();
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [goTo, setGoTo] = useState<string | null>(null);
  // ปิดหน้าต่าง = ถอยประวัติ 1 ช่อง ต้องรอให้ถอยเสร็จก่อนค่อยเปลี่ยนหน้า ไม่งั้นการเปลี่ยนหน้าหาย
  useEffect(() => {
    if (id || !goTo) return;
    whenHistorySettled(() => router.push(`/daily-workers/w/${goTo}`));
  }, [id, goTo, router]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          data-testid="worker-add"
          onClick={() => {
            setDone(null);
            setId(crypto.randomUUID());
          }}
          className="inline-flex min-h-10 items-center gap-2 rounded-full bg-(--brand-navy) px-4 text-sm font-semibold text-white"
        >
          <UserPlus className="h-4 w-4" />{tx.raw("k244")}</button>
        {done && (
          <span role="status" data-testid="worker-added" className="text-sm text-(--ink)">
            {done}
          </span>
        )}
      </div>
      {props.unfinished.map((u) => (
        <div key={u.userId} className="flex flex-wrap items-center gap-2 rounded-xl border border-(--tone-warn)/40 bg-(--tone-warn)/10 px-3 py-2 text-sm">
          <span>{u.name}{tx.raw("k245")}</span>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await finishWorkerAction(u.userId);
                setError(r.ok ? null : r.error);
                router.refresh();
              })
            }
            className="rounded-full border border-(--line) bg-(--bg) px-3 py-1 font-semibold disabled:opacity-50"
          >{tx.raw("k246")}</button>
        </div>
      ))}
      {error && <p className="m-0 text-sm text-(--tone-danger)">{errorText(error)}</p>}
      <Dialog open={!!id} onOpenChange={(o) => !o && setId(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tx.raw("k247")}</DialogTitle>
          </DialogHeader>
          {id && (
            <Form
              key={id}
              id={id}
              {...props}
              onSaved={(employmentId, name) => {
                setId(null);
                setDone(tx("k248", { p0: String(name) }));
                setGoTo(employmentId);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Form({ id, places, placeId: initialPlace, departments, shifts, today, canPay, onSaved }: AddWorkerProps & { id: string; onSaved: (employmentId: string, name: string) => void }) {
  const tx = usePayUiTx();
  const [firstName, setFirst] = useState("");
  const [lastName, setLast] = useState("");
  const [departmentId, setDept] = useState("");
  const [placeId, setPlace] = useState(initialPlace);
  const [shift, setShift] = useState(shifts[0]?.id ?? OWN);
  const [from, setFrom] = useState("08:00");
  const [to, setTo] = useState("17:00");
  const [startsOn, setStartsOn] = useState(today);
  const [wage, setWage] = useState("");
  const [chat, setChat] = useState(false);
  const [sameNameOf, setSameNameOf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const name = `${firstName} ${lastName}`.trim();

  const save = () =>
    start(async () => {
      if (shift === OWN && to <= from) return setError(tx.raw("k249"));
      const r = await addWorkerAction({
        id,
        firstName,
        lastName,
        departmentId: departmentId || null,
        placeId: placeId || null,
        startsOn,
        chat,
        week: Array<string>(7).fill(shift === OWN ? `t:${from}-${to}` : shift),
        dailyWage: wage.trim() ? Number(wage) : null,
        // ยืนยันชื่อซ้ำเฉพาะชื่อที่เพิ่งเตือน — แก้ชื่อแล้วเตือนใหม่
        allowSameName: sameNameOf === name,
      }).catch(() => ({ error: tx.raw("k250") }) as { error: string; duplicate?: true });
      if ("employmentId" in r) return onSaved(r.employmentId, name);
      setError(r.error);
      if (r.duplicate) setSameNameOf(name);
    });

  return (
    <form
      data-save-toast="off"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="flex flex-col gap-4 text-sm"
    >
      <p className="m-0 text-(--ink-soft)">{tx.raw("k251")}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">{tx.raw("k252")}<input data-testid="worker-first" required maxLength={100} value={firstName} onChange={(e) => setFirst(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1">{tx.raw("k253")}<input data-testid="worker-last" maxLength={100} value={lastName} onChange={(e) => setLast(e.target.value)} className={field} />
        </label>
      </div>
      {places.length > 0 && (
        <label className="flex flex-col gap-1">{tx.raw("k503")}<select data-testid="worker-place" value={placeId} onChange={(e) => setPlace(e.target.value)} className={field}>
            <option value="">{tx.raw("k519")}</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1">{tx.raw("k254")}<select data-testid="worker-dept" value={departmentId} onChange={(e) => setDept(e.target.value)} className={field}>
          <option value="">{tx.raw("k255")}</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">{tx.raw("k256")}<select data-testid="worker-shift" value={shift} onChange={(e) => setShift(e.target.value)} className={field}>
          {shifts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} {minutesToHm(s.start)}–{minutesToHm(s.end)}
            </option>
          ))}
          <option value={OWN}>{tx.raw("k257")}</option>
        </select>
      </label>
      {shift === OWN && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">{tx.raw("k258")}<input data-testid="worker-from" type="time" required value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1">{tx.raw("k259")}<input data-testid="worker-to" type="time" required value={to} onChange={(e) => setTo(e.target.value)} className={field} />
          </label>
        </div>
      )}
      <div className="flex flex-col gap-1">{tx.raw("k260")}<FormDateField name="startsOn" value={startsOn} onChange={setStartsOn} aboveModal label={tx.raw("k260")} />
      </div>
      {canPay ? (
        <label className="flex flex-col gap-1">{tx.raw("k261")}<input data-testid="worker-wage" inputMode="decimal" value={wage} onChange={(e) => setWage(e.target.value.replace(/[^\d.]/g, ""))} placeholder={tx.raw("k262")} className={field} />
        </label>
      ) : (
        <p className="m-0 text-(--ink-soft)">{tx.raw("k263")}</p>
      )}
      <label className="flex items-start gap-3 rounded-xl border border-(--line) p-3">
        <input data-testid="worker-chat" type="checkbox" checked={chat} onChange={(e) => setChat(e.target.checked)} className="mt-1 h-5 w-5" />
        <span>
          <b>{tx.raw("k264")}</b>
          <span className="block text-(--ink-soft)">{tx.raw("k265")}</span>
        </span>
      </label>
      {error && (
        <p role="alert" data-testid="worker-error" className="m-0 text-(--tone-danger)">
          {errorText(error)}
        </p>
      )}
      <button type="submit" data-testid="worker-save" disabled={pending} className="min-h-12 rounded-full bg-(--brand-navy) font-semibold text-white disabled:opacity-50">
        {pending ? tx.raw("k266") : sameNameOf === name ? tx.raw("k267") : tx.raw("k247")}
      </button>
    </form>
  );
}

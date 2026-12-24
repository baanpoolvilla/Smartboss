"use client";

import { useCallback, useEffect, useState } from "react";
import { compressImage } from "@/modules/chat/lib/image-compress";
import type { UploadedFile } from "@/modules/requests/actions";
import { mFetch } from "./m-fetch";
import { bigButton, field, LoadState, navyButton, plainButton, Screen, type OpenPage } from "./ui";

interface Options {
  kinds: string[];
  people: { userId: string; name: string }[];
  otRates: { id: string; label: string }[];
  today: string;
}

const LABEL: Record<string, string> = { expense: "เบิกค่าใช้จ่าย", cash_advance: "เบิกไปซื้อของ", advance: "เบิกล่วงหน้า", ot: "OT" };

interface Check {
  amount: number | null;
  payHidden: boolean;
  blocks: string[];
  warns: string[];
  approvers: string[];
}

/** ยื่นเบิกเงิน/OT แบบย่อ — กติกาทั้งหมดตรวจที่เซิร์ฟเวอร์ (action เดียวกับเว็บ) */
export function MoneyForm({ openPage, onClose }: { openPage: OpenPage; onClose: () => void }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kind, setKind] = useState("expense");
  const [person, setPerson] = useState("");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("");
  const [otStart, setOtStart] = useState("");
  const [otEnd, setOtEnd] = useState("");
  const [rateId, setRateId] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await mFetch<Options>("/api/m/requests/new");
      setOptions(data);
      setDay(data.today);
      setRateId(data.otRates[0]?.id ?? "");
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงข้อมูลจากเซิร์ฟเวอร์ตอนเปิดหน้า
    void load();
  }, [load]);

  const role = kind === "expense" ? "receipt" : "evidence";
  const request = () => ({ kind, beneficiaryUserId: person, title, detail, amount: Number(amount.replace(/,/g, "")), workDate: day, otStart, otEnd, otRateId: rateId, attachments: files });

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const attach = (picked: File[]) =>
    run(async () => {
      const form = new FormData();
      form.set("role", role);
      for (const file of picked.slice(0, 10)) {
        const small = file.type.startsWith("image/") && file.type !== "image/gif" ? await compressImage(file).then((c) => c.full, () => file) : file;
        form.append("files", small);
      }
      const res = await mFetch<{ files: UploadedFile[] }>("/api/m/requests/files", form);
      setFiles((list) => [...list, ...res.files]);
    });

  const back = (
    <button type="button" onClick={onClose} className={`${plainButton} h-12`}>
      กลับ
    </button>
  );

  if (code) {
    return (
      <Screen title="เบิกเงิน / OT" action={back}>
        <p role="status" className="text-sm">ส่งคำขอ {code} แล้ว</p>
      </Screen>
    );
  }

  const ready = title.trim() && (kind === "ot" ? otStart && otEnd : Number(amount.replace(/,/g, "")) > 0);

  return (
    <Screen title="เบิกเงิน / OT" action={back}>
      <LoadState error={loadError} loading={!options} onRetry={() => void load()} />
      {options && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {options.kinds.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  setFiles([]);
                  setCheck(null);
                  setError(null);
                  setPerson("");
                }}
                className={kind === k ? navyButton : bigButton}
              >
                {LABEL[k] ?? k}
              </button>
            ))}
          </div>
          {(kind === "ot" || kind === "advance") && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              ให้ใคร
              <select value={person} onChange={(e) => { setPerson(e.target.value); setCheck(null); }} className={field}>
                <option value="">ตัวเอง</option>
                {options.people.map((p) => (
                  <option key={p.userId} value={p.userId}>{p.name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {kind === "ot" ? "ทำอะไร" : "รายการที่ขอเบิก"}
            <input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} className={field} />
          </label>
          {kind !== "ot" && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              จำนวนเงิน (บาท)
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} />
            </label>
          )}
          {kind !== "advance" && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              วันที่
              <input type="date" max={options.today} value={day} onChange={(e) => { setDay(e.target.value); setCheck(null); }} className={field} />
            </label>
          )}
          {kind === "ot" && (
            <div className="flex gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-semibold">
                ตั้งแต่
                <input type="time" value={otStart} onChange={(e) => { setOtStart(e.target.value); setCheck(null); }} className={field} />
              </label>
              <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-semibold">
                ถึง
                <input type="time" value={otEnd} onChange={(e) => { setOtEnd(e.target.value); setCheck(null); }} className={field} />
              </label>
            </div>
          )}
          {kind === "ot" && options.otRates.length > 1 && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              อัตรา OT
              <select value={rateId} onChange={(e) => { setRateId(e.target.value); setCheck(null); }} className={field}>
                {options.otRates.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            รายละเอียด (ไม่ใส่ก็ได้)
            <input value={detail} maxLength={2000} onChange={(e) => setDetail(e.target.value)} className={field} />
          </label>
          <label className={`${bigButton} flex items-center justify-center`}>
            {kind === "expense" ? "ถ่ายรูป / แนบใบเสร็จ" : "แนบรูปหรือ PDF (ไม่ใส่ก็ได้)"}
            <input
              type="file"
              accept="image/*,application/pdf"
              multiple
              disabled={busy}
              className="sr-only"
              onChange={(e) => {
                void attach(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </label>
          {files.length > 0 && (
            <ul className="flex flex-col gap-2">
              {files.map((f) => (
                <li key={f.url} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 break-words">
                    {f.name}
                    {f.duplicateOf && <span className="block text-(--danger)">ไฟล์นี้เคยใช้เบิกในใบ {f.duplicateOf}</span>}
                  </span>
                  <button type="button" onClick={() => setFiles((list) => list.filter((x) => x.url !== f.url))} className={`${plainButton} h-12`}>
                    เอาออก
                  </button>
                </li>
              ))}
            </ul>
          )}
          {kind === "ot" && (
            <button
              type="button"
              disabled={busy || !otStart || !otEnd}
              onClick={() => void run(async () => setCheck(await mFetch<Check>("/api/m/requests/new", { ...request(), preview: true })))}
              className={bigButton}
            >
              ตรวจก่อนส่ง
            </button>
          )}
          {check && (
            <div className="flex flex-col gap-1 text-sm">
              {check.amount !== null && !check.payHidden && <p>ยอดโดยประมาณ ฿{check.amount.toLocaleString("th-TH", { maximumFractionDigits: 2 })}</p>}
              {check.blocks.map((b) => <p key={b} className="text-(--danger)">{b}</p>)}
              {check.warns.map((w) => <p key={w} className="text-(--tone-warn)">{w}</p>)}
              {check.approvers.length > 0 && <p className="text-(--ink-soft)">ผู้อนุมัติ: {check.approvers.join(", ")}</p>}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-(--danger)">{error}</p>}
          <button
            type="button"
            disabled={busy || !ready}
            onClick={() => void run(async () => setCode((await mFetch<{ code: string }>("/api/m/requests/new", request())).code))}
            className={navyButton}
          >
            {busy ? "กำลังส่ง…" : "ส่งคำขอ"}
          </button>
          <button type="button" onClick={() => openPage("/requests/new")} className={bigButton}>
            ช่าง/ร้าน · OT หลายคน · ไม่มีบิล (เปิดหน้าเว็บ)
          </button>
        </>
      )}
    </Screen>
  );
}

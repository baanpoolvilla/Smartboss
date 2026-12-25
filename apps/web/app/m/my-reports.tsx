"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MiniReportRound } from "@/app/api/m/reports/route";
import { uploadCompressedImage } from "@/modules/report_task/lib/image-resize";
import { mFetch } from "./m-fetch";
import { bigButton, field, navyButton, type OpenPage } from "./ui";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

const key = (r: MiniReportRound) => `${r.topicId}:${r.roundId}`;

/** รายงานที่ฉันต้องส่งวันนี้ · ส่งย้อนหลัง/ส่งล่วงหน้า/แนบไฟล์อื่น ใช้หน้าห้องรายงานบนเว็บ */
export function MyReports({ openPage }: { openPage: OpenPage }) {
  const tx = useOfficeUiTx();
  const [items, setItems] = useState<MiniReportRound[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await mFetch<{ items: MiniReportRound[] }>("/api/m/reports")).items);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงข้อมูลจากเซิร์ฟเวอร์ตอนเปิดหน้า
    void load();
  }, [load]);

  return (
    <>
      {done && <p role="status" className="text-sm text-(--tone-ok)">{done}</p>}
      {error && <p role="alert" className="text-sm text-(--danger)">{errorText(error)}</p>}
      {items.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-(--ink-soft)">{tx.raw("k463")}</h2>
          {items.map((r) =>
            openKey === key(r) ? (
              <ReportForm
                key={key(r)}
                round={r}
                openPage={openPage}
                onClose={() => setOpenKey(null)}
                onSent={(late) => {
                  setOpenKey(null);
                  setDone(tx("k464", { p0: String(r.room), p1: String(late ? tx.raw("k465") : "") }));
                  void load();
                }}
              />
            ) : (
              <button
                key={key(r)}
                type="button"
                onClick={() => {
                  setDone(null);
                  setOpenKey(key(r));
                }}
                className={`${bigButton} flex items-center justify-between gap-3 text-left`}
              >
                <span className="min-w-0 break-words">{[r.room, r.round].filter(Boolean).join(" · ")}</span>
                <span className={`shrink-0 text-sm ${r.late ? "text-(--danger)" : "text-(--ink-soft)"}`}>
                  {r.locked ? tx.raw("k466") : r.late ? tx("k467", { p0: String(r.time) }) : tx("k468", { p0: String(r.time) })}
                </span>
              </button>
            ),
          )}
        </section>
      )}
    </>
  );
}

function ReportForm({
  round,
  openPage,
  onClose,
  onSent,
}: {
  round: MiniReportRound;
  openPage: OpenPage;
  onClose: () => void;
  onSent: (late: boolean) => void;
}) {
  const tx = useOfficeUiTx();
  const [title, setTitle] = useState("");
  const [text, setText] = useState(round.template);
  const [images, setImages] = useState<{ url: string; size: number; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  function insert(mark: string) {
    const at = box.current?.selectionStart ?? text.length;
    setText(text.slice(0, at) + mark + text.slice(at));
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at + mark.length, at + mark.length);
    });
  }

  async function attach(files: File[]) {
    setBusy(true);
    setError(null);
    try {
      for (const file of files.slice(0, Math.max(0, round.maxImages - images.length))) {
        const { url, size } = await uploadCompressedImage(file);
        setImages((list) => [...list, { url, size, name: file.name }]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await mFetch<{ late: boolean }>("/api/m/reports", { topicId: round.topicId, roundId: round.roundId, title, text, images });
      onSent(res.late);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-(--radius) border border-(--line) p-3">
      <p className="text-sm font-semibold">{[round.room, round.round, tx("k469", { p0: String(round.time) })].filter(Boolean).join(" · ")}</p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">{tx.raw("k470")}<input value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} className={field} />
      </label>
      {round.needsColor && round.template && (
        <div className="flex gap-2">
          {["🟢", "🟡", "🔴"].map((mark) => (
            <button key={mark} type="button" onClick={() => insert(mark)} className={bigButton}>
              {mark}
            </button>
          ))}
        </div>
      )}
      <label className="flex flex-col gap-1.5 text-sm font-semibold">{tx.raw("k471")}<textarea ref={box} rows={10} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-(--radius) border border-(--line) bg-(--bg) p-3 text-base font-normal" />
      </label>
      <label className={`${bigButton} flex items-center justify-center`}>{tx.raw("k472")}{round.minImages > 0 ? tx("k473", { p0: String(round.minImages) }) : ""}
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            void attach(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </label>
      {images.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {images.map((i) => (
            <li key={i.url}>
              <button type="button" aria-label={tx("k474", { p0: String(i.name) })} onClick={() => setImages((list) => list.filter((x) => x.url !== i.url))} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.url} alt={i.name} className="h-20 w-20 rounded-(--radius) object-cover" />
                <span aria-hidden className="absolute right-0 top-0 flex h-6 w-6 items-center justify-center rounded-full bg-(--brand-navy) text-white">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-(--danger)">{errorText(error)}</p>}
      <button type="button" disabled={busy || round.locked || !title.trim()} onClick={() => void send()} className={navyButton}>
        {busy ? tx.raw("k395") : round.locked ? tx.raw("k475") : tx.raw("k476")}
      </button>
      <button type="button" onClick={onClose} className={bigButton}>{tx.raw("k280")}</button>
      <button type="button" onClick={() => openPage(round.link)} className={bigButton}>{tx.raw("k477")}</button>
    </div>
  );
}

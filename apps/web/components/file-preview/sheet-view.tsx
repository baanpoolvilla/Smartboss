"use client";

import { useEffect, useMemo, useState } from "react";
import { FileText, Loader2, Search } from "lucide-react";

import { previewApi } from "@/lib/doc-preview";
import { useCommonTx } from "@/lib/area-tx/common";

/**
 * Excel / ods / Numbers เป็นตารางจริง (SheetJS อ่านในหน้าเว็บ — โหลดเฉพาะตอนเปิดไฟล์ตาราง)
 * แท็บสลับชีต · ค้นหา (กรองแถวที่มีคำนั้น) · หัวคอลัมน์ A B C และเลขแถวแบบ Excel
 * ตัวเลข/วันที่แสดงตามรูปแบบที่ตั้งไว้ในไฟล์ · สูตรแสดงผลลัพธ์ที่บันทึกไว้ (ไม่คำนวณใหม่)
 * ปุ่ม "ดูแบบหน้ากระดาษ" → แปลงเป็นหน้าเหมือนพิมพ์ (ต้องใช้ soffice บนเซิร์ฟเวอร์)
 */
const MAX_ROWS = 5000;
const MAX_COLS = 200;

type Sheet = { name: string; rows: string[][]; totalRows: number; cols: number };

function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function SheetView({ url, onFail, onPages }: { url: string; onFail: () => void; onPages: () => void }) {
  const tx = useCommonTx();
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [active, setActive] = useState(0);
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [XLSX, res] = await Promise.all([import("xlsx"), fetch(previewApi(url, "raw"))]);
        if (!res.ok) throw new Error(String(res.status));
        const wb = XLSX.read(await res.arrayBuffer(), { type: "array", cellDates: true, dense: true });
        const out: Sheet[] = wb.SheetNames.map((name) => {
          const ws = wb.Sheets[name]!;
          const all = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: "", blankrows: true });
          // ตัดแถวว่างท้ายชีต
          let last = all.length;
          while (last > 0 && all[last - 1]!.every((c) => String(c).trim() === "")) last--;
          const rows = all.slice(0, Math.min(last, MAX_ROWS)).map((r) => r.slice(0, MAX_COLS).map((c) => String(c ?? "")));
          const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
          return { name, rows, totalRows: last, cols };
        });
        if (live) setSheets(out);
      } catch (err) {
        console.error("[file-preview] อ่านตารางไม่สำเร็จ", err);
        if (live) onFail();
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const sheet = sheets?.[active];
  const term = q.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!sheet) return [];
    const idx = sheet.rows.map((r, i) => ({ r, i }));
    return term ? idx.filter(({ r }) => r.some((c) => c.toLowerCase().includes(term))) : idx;
  }, [sheet, term]);

  if (!sheets) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-white">
        <Loader2 className="h-7 w-7 animate-spin" />
        <p className="mt-3 text-sm">{tx.raw("k135")}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" data-testid="file-preview-sheet">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-2 pb-2 sm:px-4">
        <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-white/10 px-3 text-sm text-white sm:max-w-xs">
          <Search className="h-4 w-4 shrink-0 text-white/70" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tx.raw("k136")}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-white/50"
            data-testid="sheet-search"
          />
        </label>
        {term && <span className="text-xs text-white/70" data-testid="sheet-found">{tx.raw("k137")}{shown.length.toLocaleString()}{tx.raw("k138")}</span>}
        <button type="button" onClick={onPages} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-white hover:bg-white/15" data-testid="sheet-as-pages">
          <FileText className="h-4 w-4" />{tx.raw("k139")}</button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-white">
        {sheet && sheet.rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-neutral-500">{tx.raw("k140")}</p>
        ) : (
          <table className="border-collapse text-[13px] text-neutral-900" data-testid="sheet-table">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="sticky left-0 z-20 min-w-10 border border-neutral-300 bg-neutral-200" />
                {Array.from({ length: sheet?.cols ?? 0 }, (_, c) => (
                  <th key={c} className="min-w-20 border border-neutral-300 bg-neutral-100 px-2 py-1 text-center text-xs font-medium text-neutral-600">{colName(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(({ r, i }) => (
                <tr key={i}>
                  <th className="sticky left-0 border border-neutral-300 bg-neutral-100 px-2 py-1 text-right text-xs font-medium text-neutral-600">{i + 1}</th>
                  {Array.from({ length: sheet!.cols }, (_, c) => {
                    const v = r[c] ?? "";
                    const hit = term && v.toLowerCase().includes(term);
                    const num = /^[-+(]?[\d,]+(\.\d+)?%?\)?$/.test(v.trim());
                    return (
                      <td key={c} className={`max-w-[28rem] truncate whitespace-nowrap border border-neutral-200 px-2 py-1 ${num ? "text-right tabular-nums" : ""} ${hit ? "bg-yellow-200" : ""}`} title={v.length > 40 ? v : undefined}>
                        {v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sheet && sheet.totalRows > sheet.rows.length && (
          <p className="p-3 text-center text-xs text-neutral-500">{tx.raw("k113")}{sheet.rows.length.toLocaleString()}{tx.raw("k141")}{sheet.totalRows.toLocaleString()}{tx.raw("k142")}</p>
        )}
      </div>

      {sheets.length > 1 && (
        <div className="flex shrink-0 gap-1 overflow-x-auto bg-neutral-800 px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]" data-testid="sheet-tabs">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setActive(i)}
              className={`shrink-0 rounded px-3 py-1.5 text-sm ${i === active ? "bg-white font-semibold text-neutral-900" : "text-white/80 hover:bg-white/10"}`}
            >
              {tx.label(s.name)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

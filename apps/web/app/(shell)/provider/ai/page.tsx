import { redirect } from "next/navigation";

import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { getAreaTx } from "@/lib/area-tx/server";
import { Chip, Panel } from "@/modules/provider/ui";

export const dynamic = "force-dynamic";

export default async function ProviderAiPage() {
  const tx = await getAreaTx("office-page");
  const L = (th: string, en: string) => (tx.en ? en : th);
  const data = await readData("provider.ai");
  if ("redirect" in data) redirect(data.redirect as string);
  const { month, rows } = data as Exclude<typeof data, { redirect: unknown }>;
  const baht = (n: number) => `฿${n.toLocaleString("th-TH", { maximumFractionDigits: 2 })}`;
  const sorted = [...rows].sort((a, b) => b.thb - a.thb || a.name.localeCompare(b.name, "th"));
  const label = new Date(`${month}-01T00:00:00+07:00`).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { month: "long", year: "numeric", timeZone: "Asia/Bangkok" });

  return (
    <AppScaffold title={L("ค่า AI รายบริษัท", "AI cost by company")} backHref="/provider" width="max-w-4xl">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <p className="text-sm text-(--ink-soft)">{label} · {L("รวม", "Total")} {baht(rows.reduce((s, r) => s + r.thb, 0))}</p>
        <Panel>
          {sorted.map((r) => {
            const pct = r.capThb > 0 ? Math.min(100, Math.round((r.thb / r.capThb) * 100)) : 0;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-sm font-bold text-(--ink)">{r.name}</p>
                  <p className="text-xs text-(--ink-soft)">{r.code} · {L(`เรียก ${r.calls} ครั้ง`, `${r.calls} calls`)}{r.ours ? ` · ${L("บริษัทของเรา", "our company")}` : ""}</p>
                </div>
                {r.capThb > 0 ? (
                  <div className="w-full sm:w-64">
                    <p className="mb-1 text-sm tabular-nums text-(--ink)">{baht(r.thb)} <span className="text-(--ink-soft)">/ {baht(r.capThb)}</span></p>
                    <div className="h-2 rounded-full bg-(--bg-soft)" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={r.name}>
                      <div className="h-2 rounded-full" style={{ width: `${pct}%`, backgroundColor: pct >= 80 ? "var(--tone-warn)" : "var(--tone-info)" }} />
                    </div>
                  </div>
                ) : (
                  <div className="flex w-full items-center gap-2 sm:w-64">
                    <Chip tone="muted">{L("ใช้ AI ไม่ได้", "AI off")}</Chip>
                    {r.thb > 0 && <span className="text-sm tabular-nums text-(--ink)">{baht(r.thb)}</span>}
                  </div>
                )}
              </li>
            );
          })}
        </Panel>
        <p className="text-xs text-(--ink-soft)">{L("เพดานคิดจากที่บริษัทตั้งไว้และแพ็กเกจของบริษัทนั้น · หน้านี้ดูอย่างเดียว", "The limit comes from the company's own setting and plan · read only")}</p>
      </div>
    </AppScaffold>
  );
}

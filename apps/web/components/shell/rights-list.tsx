import { Check, Minus } from "lucide-react";
import type { Rights } from "@/lib/onboarding/rights";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";

/** รายการ "ทำอะไรได้ / ยังทำไม่ได้" — หน้าวันแรก และตอนเลือกตำแหน่งที่จะเชิญ */
export function RightsList({ rights, you = false }: { rights: Rights; you?: boolean }) {
  const tx = useMoreUiTx();
  const group = (title: string, rows: string[], ok: boolean) =>
    rows.length > 0 && (
      <div>
        <p className="m-0 text-sm font-semibold text-(--ink)">{title}</p>
        <ul className="m-0 mt-1.5 flex list-none flex-col gap-1.5 p-0" data-testid={ok ? "rights-can" : "rights-cannot"}>
          {rows.map((r) => (
            <li key={r} className={`flex items-start gap-2 text-sm ${ok ? "text-(--ink)" : "text-(--ink-soft)"}`}>
              {ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-(--brand-navy)" aria-hidden /> : <Minus className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
              <span className="min-w-0">{r}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-testid="rights">
      {group(you ? tx.raw("k95") : tx.raw("k96"), rights.can, true)}
      {group(you ? tx.raw("k97") : tx.raw("k98"), rights.cannot, false)}
    </div>
  );
}

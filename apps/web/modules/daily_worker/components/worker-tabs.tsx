import Link from "next/link";
import { usePayUiTx } from "@/lib/area-tx/pay-ui";

const TABS = [
  { id: "today", label: "ลงเวลาวันนี้", href: "/daily-workers/today" },
  { id: "table", label: "ตารางคนงาน", href: "/daily-workers" },
  { id: "pay", label: "จ่ายเงิน", href: "/daily-workers/pay" },
] as const;

/** แท็บบนของเมนู "คนงาน" ในระบบบุคคล — หน้าตาเดียวกับแท็บ ทะเบียน | คะแนน & เกรด ของหน้าพนักงาน (ผู้ใช้ 23/12/2569) */
export function WorkerTabs({ active }: { active: (typeof TABS)[number]["id"] }) {
  const tx = usePayUiTx();
  return (
    <nav aria-label={tx.raw("k443")} className="mb-4 flex gap-1 overflow-x-auto border-b border-(--line)">
      {TABS.map((t) => (
        <Link
          prefetch={false}
          key={t.id}
          href={t.href}
          aria-current={active === t.id ? "page" : undefined}
          className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${active === t.id ? "border-(--app-strong,var(--ink)) text-(--ink)" : "border-transparent text-(--ink-soft) hover:text-(--ink)"}`}
        >
          {tx.label(t.label)}
        </Link>
      ))}
    </nav>
  );
}

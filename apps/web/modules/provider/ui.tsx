import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";

export type Tone = "info" | "warn" | "danger" | "muted";
const TONE: Record<Tone, string> = { info: "var(--tone-info)", warn: "var(--tone-warn)", danger: "var(--danger)", muted: "var(--ink-soft)" };
export const tint = (tone: Tone, pct = 12) => `color-mix(in srgb, ${TONE[tone]} ${pct}%, transparent)`;

export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className="inline-block shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap" style={{ color: TONE[tone], backgroundColor: tint(tone) }}>
      {children}
    </span>
  );
}

/** เรื่องที่ต้องดู — ตัวเลขใหญ่ กดแล้วไปหน้าที่จัดการได้ */
export function Attention({ href, count, label, tone, icon: Icon }: { href: string; count: number; label: string; tone: Tone; icon: LucideIcon }) {
  const t: Tone = count > 0 ? tone : "muted";
  return (
    <Link href={href} className="flex min-h-[76px] items-center gap-2.5 sm:gap-3.5 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card) transition-colors hover:bg-(--bg-soft)">
      <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-full sm:grid" style={{ color: TONE[t], backgroundColor: tint(t) }}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="text-3xl font-bold tabular-nums" style={{ color: count > 0 ? TONE[t] : "var(--ink-soft)" }}>{count}</span>
      <span className="min-w-0 flex-1 text-sm font-semibold text-(--ink)">{label}</span>
    </Link>
  );
}

export function HubCard({ href, icon: Icon, tone, title, value, hint }: { href: string; icon: LucideIcon; tone: Tone; title: string; value: string; hint: string }) {
  return (
    <Link href={href} className="group flex flex-col gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 shadow-(--shadow-card) transition-colors hover:border-(--app-strong) sm:gap-3 sm:p-5">
      <span className="flex items-center gap-2 sm:gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-(--radius) sm:h-10 sm:w-10" style={{ color: TONE[tone], backgroundColor: tint(tone) }}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-sm font-bold text-(--ink)">{title}</span>
        <ChevronRight className="hidden h-4 w-4 shrink-0 sm:block text-(--ink-soft) transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
      <span className="text-xl font-bold tabular-nums text-(--ink) sm:text-2xl">{value}</span>
      <span className="text-xs text-(--ink-soft)">{hint}</span>
    </Link>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2.5 text-sm font-bold text-(--ink-soft)">{children}</h2>;
}

export function Panel({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) shadow-(--shadow-card)">{children}</ul>;
}

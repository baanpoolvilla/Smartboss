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

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2.5 text-sm font-bold text-(--ink-soft)">{children}</h2>;
}

export function Panel({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-(--line) overflow-hidden rounded-(--radius-lg) border border-(--line) bg-(--bg) shadow-(--shadow-card)">{children}</ul>;
}

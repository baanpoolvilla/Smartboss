"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight, Lock, Volume2 } from "lucide-react";
import { Icon } from "@/components/icon";
import { BackLink } from "@/components/module/back-link";
import { cn } from "@smartboss/ui/cn";
import { ChatSettings } from "@/modules/chat/components/chat-settings";
import {
  NOTIF_MODULES,
  applyLevel,
  isCustom,
  isTopicOn,
  setTopics,
  type NotifModuleDef,
  type NotifPrefs,
} from "@/modules/notifications/prefs";
import { useNotifPrefs } from "@/modules/notifications/use-notification-prefs";
import { useCommonTx } from "@/lib/area-tx/common";

const TOTAL = NOTIF_MODULES.filter((m) => !m.locked).reduce((n, m) => n + m.topics.length, 0);

function onCount(prefs: NotifPrefs, m: NotifModuleDef) {
  return m.topics.filter((t) => isTopicOn(prefs, t.id)).length;
}

/**
 * หน้าตั้งค่าแจ้งเตือน — บนสุดเลือก "ระดับ" กดครั้งเดียว ใต้นั้นปรับเองทีละโมดูล/หัวข้อ
 * มือถือ: รายการโมดูล → กดเข้าไปหน้าหัวข้อ (?m=โมดูล — ปุ่มย้อนกลับของเครื่องพากลับรายการ)
 * คอม: ซ้ายรายการ ขวาหัวข้อของโมดูลที่เลือก
 * ทุกสวิตช์มีคำว่า "เปิด/ปิด" กำกับ · กดแล้วมีผลทันที ไม่ต้องกดบันทึก
 */
export function NotificationSettingsClient() {
  const tx = useCommonTx();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const prefs = useNotifPrefs((s) => s.prefs);
  const loaded = useNotifPrefs((s) => s.loaded);
  const load = useNotifPrefs((s) => s.load);
  const save = useNotifPrefs((s) => s.save);
  const [soundOpen, setSoundOpen] = useState(false);

  useEffect(() => {
    // เข้าหน้านี้ = โหลดใหม่เสมอ (อาจแก้จากอีกเครื่องมา)
    void load();
  }, [load]);

  const openId = searchParams.get("m");
  const selected = NOTIF_MODULES.find((m) => m.id === openId && !m.locked) ?? null;
  // คอมเปิดโมดูลแรกไว้ให้เสมอ — มือถือไม่มี ?m = หน้ารายการ
  const desktopSelected = selected ?? NOTIF_MODULES[0]!;

  function openModule(id: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("m", id);
    const url = `${pathname}?${params.toString()}`;
    // คอม: สลับโมดูลในหน้าเดียว ไม่ต้องสะสมประวัติ · มือถือ: เข้าหน้าหัวข้อ ปุ่มย้อนกลับพากลับรายการ
    if (window.matchMedia("(min-width: 1024px)").matches) router.replace(url, { scroll: false });
    else router.push(url, { scroll: false });
  }

  // สองแบบ: "เห็นทั้งหมด" หรือ "เลือกเอง" (ปิดหัวข้อไหนก็กลายเป็นเลือกเองอัตโนมัติ) — ระดับ "สำคัญ/ปกติ" เอาออก
  // เพราะเรื่องที่สำคัญของแต่ละคน/แผนกไม่เท่ากัน ชื่อระดับทำให้งง
  const custom = isCustom(prefs);
  const onTotal = NOTIF_MODULES.filter((m) => !m.locked).reduce((n, m) => n + onCount(prefs, m), 0);
  const choices = [
    { id: "all", emoji: "👀", label: tx.raw("k21"), hint: tx.raw("k22"), on: !custom, count: TOTAL },
    { id: "custom", emoji: "✏️", label: tx.raw("k23"), hint: tx.raw("k24"), on: custom, count: onTotal },
  ] as const;

  const levelPicker = (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label={tx.raw("k25")}>
      {choices.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={c.on}
          disabled={!loaded}
          // "เลือกเอง" เป็นสถานะ ไม่ใช่คำสั่ง — กดแล้วไม่เปลี่ยนอะไร แค่บอกให้ปิดหัวข้อด้านล่าง
          onClick={() => c.id === "all" && custom && void save(applyLevel(prefs, "all"))}
          className={cn(
            "flex items-center gap-3 rounded-xl border-[1.5px] bg-(--bg) px-3 py-2.5 text-left transition-colors disabled:opacity-60",
            c.on ? "border-(--brand-green) bg-(--brand-green)/6" : "border-(--line) hover:border-(--ink-soft)/40"
          )}
        >
          <span className={cn("h-4 w-4 shrink-0 rounded-full border-2", c.on ? "border-[5px] border-(--brand-green)" : "border-(--ink-soft)/50")} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-(--ink)">
              {c.emoji} {tx.label(c.label)}
            </span>
            <span className="block text-xs text-(--ink-soft)">{tx.label(c.hint)}</span>
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-(--ink-soft)">
            {c.count}/{TOTAL}
          </span>
        </button>
      ))}
    </div>
  );

  const moduleList = (highlight: string | null) => (
    <div className="overflow-hidden rounded-2xl border border-(--line) bg-(--bg)">
      {NOTIF_MODULES.map((m, i) => {
        const n = onCount(prefs, m);
        const status = m.locked ? (
          <span className="flex items-center gap-1 text-[11px] text-(--ink-soft)">
            <Lock className="h-3 w-3" />{tx.raw("k26")}</span>
        ) : n === m.topics.length ? (
          <StatusPill tone="on">{tx.raw("k27")}</StatusPill>
        ) : n === 0 ? (
          <StatusPill tone="off">{tx.raw("k28")}</StatusPill>
        ) : (
          <StatusPill tone="part">{tx.raw("k29")}{n}/{m.topics.length}
          </StatusPill>
        );
        const body = (
          <>
            <ModuleIcon m={m} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-(--ink)">{tx.label(m.name)}</span>
              {m.locked && <span className="block truncate text-[11px] text-(--ink-soft)">{m.topics[0]!.hint}</span>}
            </span>
            {status}
            {!m.locked && <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft) lg:hidden" />}
          </>
        );
        const cls = cn(
          "flex w-full items-center gap-3 px-3 py-2.5 text-left",
          i > 0 && "border-t border-(--line)",
          !m.locked && "hover:bg-(--bg-soft)",
          highlight === m.id && "lg:bg-(--bg-soft)"
        );
        return m.locked ? (
          <div key={m.id} className={cls}>
            {body}
          </div>
        ) : (
          <button key={m.id} type="button" onClick={() => openModule(m.id)} className={cls} aria-current={highlight === m.id}>
            {body}
          </button>
        );
      })}
    </div>
  );

  const soundRow = (
    <button
      type="button"
      onClick={() => setSoundOpen(true)}
      className="flex w-full items-center gap-3 rounded-2xl border border-(--line) bg-(--bg) px-3 py-2.5 text-left hover:bg-(--bg-soft)"
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-(--bg-soft) text-(--ink-soft)">
        <Volume2 className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-(--ink)">{tx.raw("k30")}</span>
        <span className="block text-[11px] text-(--ink-soft)">{tx.raw("k31")}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-(--ink-soft)" />
    </button>
  );

  const note = (
    <p className="px-1 text-xs leading-relaxed text-(--ink-soft)">{tx.raw("k32")}</p>
  );

  const detail = (m: NotifModuleDef, showBack: boolean) => {
    const n = onCount(prefs, m);
    const allOn = n > 0;
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          {showBack && (
            <button
              type="button"
              onClick={() => router.back()}
              className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-(--ink-soft) hover:bg-(--bg-soft)"
              aria-label={tx.raw("k33")}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <ModuleIcon m={m} />
          <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-(--ink)">{tx.label(m.name)}</h2>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-(--line) bg-(--bg) px-3 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-(--ink)">{tx.raw("k34")}</span>
            <span className="block text-[11px] text-(--ink-soft)">
              {allOn ? tx("k35", { p0: String(n), p1: String(m.topics.length) }) : tx.raw("k36")}
            </span>
          </span>
          <Toggle
            on={allOn}
            disabled={!loaded}
            label={tx("k37", { p0: String(tx.label(m.name)) })}
            onChange={(next) => void save(setTopics(prefs, m.topics.map((t) => t.id), next))}
          />
        </div>

        <p className="px-1 text-[11px] font-medium tracking-wide text-(--ink-soft)">{tx.raw("k38")}</p>
        <div className="overflow-hidden rounded-2xl border border-(--line) bg-(--bg)">
          {m.topics.map((t, i) => {
            const on = isTopicOn(prefs, t.id);
            return (
              <div key={t.id} className={cn("flex items-center gap-3 px-3 py-2.5", i > 0 && "border-t border-(--line)")}>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm text-(--ink)", !on && "text-(--ink-soft)")}>{tx.label(t.label)}</span>
                  <span className="block text-[11px] text-(--ink-soft)">{tx.label(t.hint)}</span>
                  {!on && tx.label(t.approval) && (
                    <span className="mt-0.5 block text-[11px] font-medium text-(--tone-warn,#b45309)">{tx.raw("k39")}{tx.label(t.approval)}</span>
                  )}
                </span>
                <Toggle on={on} disabled={!loaded} label={tx.label(t.label)} onChange={(next) => void save(setTopics(prefs, [t.id], next))} />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full">
      {/* มือถือ: หน้าหัวข้อของโมดูล */}
      {selected && <div className="lg:hidden">{detail(selected, true)}</div>}

      {/* มือถือ: หน้ารายการ · คอม: ซ้าย */}
      <div className={cn("lg:grid lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:gap-8", selected && "max-lg:hidden")}>
        <div className="flex flex-col gap-4">
          <header className="flex items-center gap-2">
            {/* กลับหน้าที่เพิ่งมา (เปิดจากกระดิ่งหน้าไหนกลับหน้านั้น) — /notifications ใช้เมื่อไม่มีประวัติ */}
            <BackLink
              href="/notifications"
              className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-(--ink-soft) hover:bg-(--bg-soft)"
              label={tx.raw("k40")}
            >
              <ArrowLeft className="h-5 w-5" />
            </BackLink>
            <h1 className="text-xl font-bold text-(--ink)">{tx.raw("k7")}</h1>
          </header>

          <section className="flex flex-col gap-2">
            <p className="px-1 text-[11px] font-medium tracking-wide text-(--ink-soft)">{tx.raw("k25")}</p>
            {levelPicker}
          </section>

          <section className="flex flex-col gap-2">
            <p className="px-1 text-[11px] font-medium tracking-wide text-(--ink-soft)">{tx.raw("k41")}</p>
            {moduleList(desktopSelected.id)}
          </section>

          {soundRow}
          <div className="lg:hidden">{note}</div>
        </div>

        <div className="hidden flex-col gap-4 lg:flex">
          {detail(desktopSelected, false)}
          {note}
        </div>
      </div>

      {soundOpen && <ChatSettings scope="system" onClose={() => setSoundOpen(false)} />}
    </div>
  );
}

function ModuleIcon({ m }: { m: NotifModuleDef }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: m.bg, color: m.color }}>
      <Icon name={m.icon} className="h-4 w-4" />
    </span>
  );
}

function StatusPill({ tone, children }: { tone: "on" | "off" | "part"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tone === "on" && "bg-(--brand-green)/12 text-(--brand-green-dark)",
        tone === "off" && "bg-(--bg-soft) text-(--ink-soft)",
        tone === "part" && "bg-[#fff4e0] text-[#b45309]"
      )}
    >
      {children}
    </span>
  );
}

/** สวิตช์ที่มีคำว่า "เปิด/ปิด" กำกับ — อ่านออกโดยไม่ต้องเดาจากสี */
function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  const tx = useCommonTx();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex shrink-0 items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-(--brand-green)/40 disabled:opacity-60"
    >
      <span className={cn("w-6 text-right text-xs font-semibold", on ? "text-(--brand-green-dark)" : "text-(--ink-soft)")}>{on ? tx.raw("k42") : tx.raw("k28")}</span>
      <span className={cn("relative h-6 w-11 rounded-full transition-colors", on ? "bg-(--brand-green)" : "bg-(--line)")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left]", on ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}

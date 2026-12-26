"use client";

import { useCallback, useEffect, useState } from "react";
import { Settings2 } from "lucide-react";
import { cn } from "@smartboss/ui/cn";
import { Button } from "@smartboss/ui/components/button";

import { ChatModal } from "@/modules/chat/components/new-chat-dialog";

import { LINE_INBOX_STATUSES, STATUS_LABELS } from "../constants";
import { api, type Detail, type ListData } from "./api";
import { Conversation } from "./conversation";
import { PartnerPanel } from "./partner-panel";
import { InboxSettings } from "./settings";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

const POLL_MS = 5000;

export const fieldClass = "h-10 w-full rounded-lg border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";

/** กล่องข้อความรวมของกลุ่ม LINE พาร์ทเนอร์ — ซ้าย: รายการกลุ่ม · กลาง: ข้อความ · ขวา: ข้อมูลพาร์ทเนอร์ */
export function LineInbox({ initialGroupId }: { initialGroupId: string | null }) {
  const tx = useOfficeUiTx();
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(initialGroupId);
  const [list, setList] = useState<ListData | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState(false);
  const [settings, setSettings] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const params = new URLSearchParams({ ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(mine ? { mine: "1" } : {}) });
        const [l, d] = await Promise.all([api<ListData>(`/api/line-inbox?${params}`), selected ? api<Detail>(`/api/line-inbox/${selected}`) : null]);
        if (!live) return;
        setList(l);
        setDetail(d);
        setError("");
      } catch (err) {
        if (live) setError((err as Error).message);
      }
    };
    const first = setTimeout(load, 200);
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [status, mine, q, selected, tick]);

  const shown = detail && detail.group.id === selected ? detail : null;
  const staffName = (id: string | null) => list?.staff.find((s) => s.id === id)?.name ?? "";
  const tab = (on: boolean) => cn("rounded-lg px-2.5 py-1.5 text-sm", on ? "bg-(--brand-navy) text-white" : "text-(--ink-soft) hover:bg-(--bg-soft)");

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-xl border border-(--line) bg-(--bg)">
      <aside className={cn("min-h-0 w-full flex-col border-r border-(--line) md:flex md:w-72 md:shrink-0", selected ? "hidden" : "flex")}>
        <div className="space-y-2 border-b border-(--line) p-2">
          <div className="flex gap-2">
            <input className={fieldClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx.raw("k606")} aria-label={tx.raw("k607")} />
            {list?.canManage && (
              <Button variant="outline" size="icon" onClick={() => setSettings(true)} aria-label={tx.raw("k608")}>
                <Settings2 className="h-4 w-4" />
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {["", ...LINE_INBOX_STATUSES].map((s) => (
              <button key={s} type="button" className={tab(status === s)} onClick={() => setStatus(s)}>
                {s ? `${tx.label(STATUS_LABELS[s as keyof typeof STATUS_LABELS])}${list?.counts[s] ? ` ${list.counts[s]}` : ""}` : tx.raw("k609")}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-(--ink-soft)">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />{tx.raw("k610")}</label>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {list?.groups.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => setSelected(g.id)}
                className={cn("w-full border-b border-(--line) px-3 py-2.5 text-left", selected === g.id ? "bg-(--bg-soft)" : "hover:bg-(--bg-soft)")}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium text-(--ink)">{g.partnerName || g.name || tx.raw("k587")}</span>
                  <span className="shrink-0 text-xs text-(--ink-soft)">{new Date(g.lastMessageAt).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { day: "numeric", month: "short" })}</span>
                </span>
                <span className="block truncate text-xs text-(--ink-soft)">{g.lastPreview}</span>
                <span className="block truncate text-xs text-(--ink-soft)">
                  {g.releasedAt ? tx.raw("k611") : tx.label(STATUS_LABELS[g.status])}
                  {g.assigneeId ? ` · ${staffName(g.assigneeId)}` : tx.raw("k612")}
                </span>
              </button>
            </li>
          ))}
          {list && list.groups.length === 0 && (
            <li className="p-4 text-sm text-(--ink-soft)">
              {q || status || mine ? tx.raw("k613") : list.canManage ? tx.raw("k614") : tx.raw("k615")}
            </li>
          )}
        </ul>
      </aside>

      <section className={cn("min-h-0 min-w-0 flex-1 flex-col md:flex", selected ? "flex" : "hidden")}>
        {error && <p className="bg-(--bg-soft) px-3 py-2 text-sm text-(--danger)">{errorText(error)}</p>}
        {shown && list ? (
          <Conversation key={shown.group.id} detail={shown} quick={list.quick} onBack={() => setSelected(null)} onPanel={() => setPanel(true)} onChanged={reload} />
        ) : (
          <div className="m-auto p-4 text-center text-sm text-(--ink-soft)">
            {selected ? tx.raw("k212") : tx.raw("k616")}
            {selected && (
              <Button variant="ghost" size="sm" className="mt-2 md:hidden" onClick={() => setSelected(null)}>{tx.raw("k381")}</Button>
            )}
          </div>
        )}
      </section>

      {shown && list && (
        <aside className="hidden min-h-0 w-72 shrink-0 overflow-y-auto border-l border-(--line) p-3 xl:block">
          <PartnerPanel key={shown.group.id} detail={shown} list={list} onChanged={reload} />
        </aside>
      )}
      {panel && shown && list && (
        <ChatModal title={tx.raw("k588")} onClose={() => setPanel(false)}>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <PartnerPanel key={shown.group.id} detail={shown} list={list} onChanged={reload} />
          </div>
        </ChatModal>
      )}
      {settings && list && (
        <ChatModal title={tx.raw("k617")} onClose={() => setSettings(false)}>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <InboxSettings list={list} onChanged={reload} />
          </div>
        </ChatModal>
      )}
    </div>
  );
}

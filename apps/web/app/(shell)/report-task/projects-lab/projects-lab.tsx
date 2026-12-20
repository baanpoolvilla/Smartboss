"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/modules/report_task/lib/utils";

/* ─────────────────────────── ข้อมูลตัวอย่าง ─────────────────────────── */

type Status = "late" | "risk" | "ok" | "done";
type Sub = {
  id: string; name: string; status: Status; pct: number; start: string; end: string;
  tasks: number; late: number; mine: number; doneAt?: string; people: string[];
};
type Topic = { id: string; name: string; icon: string; owner: string; subs: Sub[] };
type Msg = { who: string; text: string; at: string; notice?: boolean; task?: { ref: string; due: string; to: string } };

const PEOPLE: Record<string, { name: string; color: string }> = {
  peem: { name: "ภีม-Katawut", color: "#64748b" },
  os: { name: "Os-Thanonchai", color: "#b45309" },
  guy: { name: "กาย-IT-Pacharapol", color: "#1d4ed8" },
  nok: { name: "Nok-Waratta", color: "#be185d" },
};

const TOPICS: Topic[] = [
  {
    id: "bpv", name: "Baanpoolvilla.com", icon: "🌐", owner: "peem",
    subs: [
      { id: "tor", name: "TOR Acceptance & Development", status: "late", pct: 0, start: "17 พ.ย.", end: "30 พ.ย.", tasks: 6, late: 3, mine: 0, people: ["os", "guy"] },
      { id: "pay", name: "Payment Gateway เฟส 2", status: "ok", pct: 40, start: "24 พ.ย.", end: "20 ธ.ค.", tasks: 5, late: 0, mine: 2, people: ["guy"] },
      { id: "seo", name: "SEO & Content", status: "risk", pct: 10, start: "20 พ.ย.", end: "15 ธ.ค.", tasks: 4, late: 0, mine: 0, people: ["nok"] },
      { id: "booking", name: "Booking Engine ใหม่", status: "ok", pct: 55, start: "10 พ.ย.", end: "25 ธ.ค.", tasks: 9, late: 0, mine: 1, people: ["guy"] },
      { id: "line", name: "LINE OA แจ้งเตือนลูกค้า", status: "ok", pct: 20, start: "25 พ.ย.", end: "20 ธ.ค.", tasks: 4, late: 0, mine: 0, people: ["nok"] },
      { id: "photo", name: "ถ่ายรูปวิลล่าชุดใหม่", status: "risk", pct: 30, start: "15 พ.ย.", end: "10 ธ.ค.", tasks: 6, late: 0, mine: 0, people: ["os"] },
      { id: "owner", name: "Owner Portal", status: "ok", pct: 5, start: "1 ธ.ค.", end: "31 ม.ค.", tasks: 7, late: 0, mine: 0, people: ["guy", "os"] },
      { id: "mobile", name: "Mobile Web ปรับความเร็ว", status: "ok", pct: 70, start: "5 พ.ย.", end: "15 ธ.ค.", tasks: 5, late: 0, mine: 0, people: ["guy"] },
      { id: "review", name: "ระบบรีวิวจากลูกค้า", status: "ok", pct: 0, start: "15 ธ.ค.", end: "31 ม.ค.", tasks: 3, late: 0, mine: 0, people: ["nok"] },
      { id: "handover", name: "System Handover", status: "done", pct: 100, start: "1 พ.ย.", end: "16 พ.ย.", tasks: 8, late: 0, mine: 0, doneAt: "16 พ.ย.", people: ["os", "guy"] },
    ],
  },
  {
    id: "sb", name: "SmartBoss", icon: "🧩", owner: "peem",
    subs: [
      { id: "uat", name: "TOR Audit & UAT", status: "ok", pct: 35, start: "17 พ.ย.", end: "31 ธ.ค.", tasks: 7, late: 0, mine: 5, people: ["guy", "os"] },
      { id: "payroll", name: "เงินเดือน 3 บริษัท", status: "done", pct: 100, start: "1 พ.ย.", end: "27 พ.ย.", tasks: 5, late: 0, mine: 0, doneAt: "27 พ.ย.", people: ["guy"] },
    ],
  },
];

/** โปรเจกต์เก่าที่ยังไม่ได้จัดเข้าหัวข้อ — แสดงเหมือนเดิม กด "ย้ายเข้าหัวข้อ" ได้ */
const LOOSE: Sub[] = [
  { id: "ads", name: "AI Agent Google Ads Automation", status: "late", pct: 30, start: "18 พ.ย.", end: "18 ธ.ค.", tasks: 8, late: 3, mine: 0, people: ["os", "guy", "nok"] },
  { id: "so", name: "SO Reconciliation System", status: "late", pct: 0, start: "23 พ.ย.", end: "30 ธ.ค.", tasks: 6, late: 1, mine: 0, people: ["os", "guy"] },
];

/** ห้องแชทของหัวข้อ: "general" = ห้องรวมของหัวข้อ + ห้องละ 1 โปรเจกต์ */
const INITIAL_MSGS: Record<string, Msg[]> = {
  "bpv:general": [
    { who: "peem", text: "สร้างหัวข้อ \"Baanpoolvilla.com\"", at: "17 พ.ย.", notice: true },
    { who: "peem", text: "ห้องนี้คุยเรื่องเว็บทั้งหมด เรื่องเฉพาะโปรเจกต์ไปคุยในห้องของโปรเจกต์นั้นนะครับ", at: "13:11" },
    { who: "os", text: "รับทราบครับ พรุ่งนี้ประชุมสรุปทุกโปรเจกต์ 10 โมงนะ", at: "09:40" },
  ],
  tor: [
    { who: "peem", text: "เปิดโปรเจกต์ \"TOR Acceptance & Development\" · 6 งาน", at: "17 พ.ย.", notice: true },
    { who: "os", text: "TOR Review รอบที่ 2", at: "14:30", task: { ref: "T-2569-0259", due: "24/11/2026", to: "peem" } },
    { who: "os", text: "User Acceptance Testing (UAT)", at: "15:21", task: { ref: "T-2569-0261", due: "27/11/2026", to: "peem" } },
    { who: "guy", text: "รอบ 2 แก้ครบ 14 ข้อแล้ว เหลือหน้าจองที่ยังค้าง", at: "10:02" },
    { who: "os", text: "หน้าจองผมทดสอบให้บ่ายนี้ครับ", at: "10:15" },
  ],
  pay: [
    { who: "guy", text: "เปิดโปรเจกต์ \"Payment Gateway เฟส 2\" · 5 งาน", at: "28 พ.ย.", notice: true },
    { who: "guy", text: "ได้ key ทดสอบของ 2C2P มาแล้ว", at: "08:30" },
    { who: "guy", text: "ทดสอบจ่ายผ่าน QR", at: "08:31", task: { ref: "T-2569-0270", due: "05/12/2026", to: "peem" } },
    { who: "guy", text: "@ภีม ช่วยดูหน้าสรุปยอดก่อนจ่ายหน่อยครับ", at: "08:45" },
  ],
  seo: [
    { who: "nok", text: "เปิดโปรเจกต์ \"SEO & Content\" · 4 งาน", at: "20 พ.ย.", notice: true },
    { who: "nok", text: "ร่างบทความ 5 วิลล่าแรกเสร็จแล้วค่ะ", at: "เมื่อวาน" },
  ],
  handover: [
    { who: "peem", text: "เปิดโปรเจกต์ \"System Handover\" · 8 งาน", at: "1 พ.ย.", notice: true },
    { who: "os", text: "ส่งมอบรหัสผ่านทุกระบบครบแล้วครับ", at: "15 พ.ย." },
    { who: "peem", text: "โปรเจกต์ \"System Handover\" เสร็จแล้ว ✓", at: "16 พ.ย.", notice: true },
  ],
  "sb:general": [
    { who: "peem", text: "สร้างหัวข้อ \"SmartBoss\"", at: "1 พ.ย.", notice: true },
    { who: "peem", text: "ห้องรวมเรื่องระบบ SmartBoss ครับ", at: "1 พ.ย." },
  ],
  owner: [
    { who: "guy", text: "เปิดโปรเจกต์ \"Owner Portal\" · 7 งาน", at: "29 พ.ย.", notice: true },
    { who: "os", text: "เจ้าของบ้านขอดูยอดจองรายเดือนด้วยครับ", at: "เมื่อวาน" },
  ],
  uat: [
    { who: "peem", text: "เปิดโปรเจกต์ \"TOR Audit & UAT\" · 7 งาน", at: "17 พ.ย.", notice: true },
    { who: "guy", text: "Form report-smartboss", at: "14:30", task: { ref: "T-2569-0259", due: "11/12/2026", to: "peem" } },
    { who: "guy", text: "ส่งผลทดสอบรอบ 3 แล้ว", at: "เสาร์" },
  ],
  payroll: [
    { who: "guy", text: "เปิดโปรเจกต์ \"เงินเดือน 3 บริษัท\" · 5 งาน", at: "1 พ.ย.", notice: true },
    { who: "peem", text: "โปรเจกต์ \"เงินเดือน 3 บริษัท\" เสร็จแล้ว ✓", at: "27 พ.ย.", notice: true },
  ],
};
/** ยังไม่ได้อ่าน (ข้อความ + การกระทำ เช่น เพิ่มงาน/ย้ายสถานะ) */
const INITIAL_UNREAD: Record<string, number> = { "bpv:general": 1, tor: 2, pay: 3, seo: 0, handover: 0, "sb:general": 0, uat: 2, payroll: 0, owner: 1 };

type Room = { id: string; name: string; status?: Status };
/** ห้องของหัวข้อ: ห้องรวม + ห้องละ 1 โปรเจกต์ (เสร็จแล้วไว้ท้าย) */
function roomsOf(t: Topic): Room[] {
  return [
    { id: `${t.id}:general`, name: "ห้องรวม" },
    ...[...t.subs.filter((s) => s.status !== "done"), ...t.subs.filter((s) => s.status === "done")].map((s) => ({ id: s.id, name: s.name, status: s.status })),
  ];
}
const isGeneral = (id: string) => id.endsWith(":general");
const sumUnread = (rooms: Room[], unread: Record<string, number>) => rooms.reduce((a, r) => a + (unread[r.id] ?? 0), 0);

/* ─────────────────────────── ชิ้นส่วนเล็ก ─────────────────────────── */

const STATUS: Record<Status, { label: string; dot: string; chip: string }> = {
  late: { label: "ล่าช้า", dot: "var(--chart-red)", chip: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300" },
  risk: { label: "อาจไม่ทัน", dot: "var(--chart-amber)", chip: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300" },
  ok: { label: "ตามแผน", dot: "var(--brand-green)", chip: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" },
  done: { label: "เสร็จแล้ว", dot: "var(--ink-soft)", chip: "bg-[var(--bg-soft)] text-[var(--ink-soft)]" },
};

function Chip({ s }: { s: Status }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold", STATUS[s].chip)}>
      {s === "done" ? "✓" : <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS[s].dot }} />}
      {STATUS[s].label}
    </span>
  );
}

function Avatar({ id, size = 22 }: { id: string; size?: number }) {
  const p = PEOPLE[id]!;
  return (
    <span title={p.name} className="inline-grid shrink-0 place-items-center rounded-full font-bold text-white ring-2 ring-[var(--bg)]"
      style={{ width: size, height: size, background: p.color, fontSize: size * 0.42 }}>
      {p.name.slice(0, 1)}
    </span>
  );
}

function Badge({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return <span className={cn("inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white", className)}>{n}</span>;
}

function Bar({ s }: { s: Sub }) {
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]">
      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(s.pct, s.pct ? 0 : 0)}%`, background: s.status === "done" ? "var(--ink-soft)" : STATUS[s.status].dot }} />
    </div>
  );
}

function LabNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 rounded-xl border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
      {children}
    </p>
  );
}

/* ─────────────────────────── หน้าหลักของ lab ─────────────────────────── */

type View = "home" | "topic" | "chat";

export function ProjectsLab() {
  const [view, setView] = useState<View>("home");
  const [topicId, setTopicId] = useState("bpv");
  const [subId, setSubId] = useState<string>("overview");
  const [chatTopic, setChatTopic] = useState("bpv");
  const [room, setRoom] = useState<string>("bpv:general");
  const [msgs, setMsgs] = useState(INITIAL_MSGS);
  const [unread, setUnread] = useState(INITIAL_UNREAD);

  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);
  const openTopic = (tid: string, sid = "overview") => { setTopicId(tid); setSubId(sid); setView("topic"); window.scrollTo({ top: 0 }); };
  const openChat = (tid: string, r = `${tid}:general`) => { setChatTopic(tid); setRoom(r); setUnread((u) => ({ ...u, [r]: 0 })); setView("chat"); window.scrollTo({ top: 0 }); };

  return (
    <div className="mx-auto grid min-w-0 max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-4 overflow-x-hidden px-1 pb-24 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-amber-400 px-2 py-0.5 text-[11.5px] font-bold text-amber-950">MOCKUP</span>
        <div className="flex max-w-full gap-1 overflow-x-auto whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--bg-soft)] p-1">
          {([["home", "① หน้าแรกโปรเจกต์"], ["topic", "② หน้าหัวข้อ"], ["chat", "③ แชทหัวข้อ"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => (k === "chat" ? openChat(chatTopic, room) : setView(k))}
              className={cn("rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors",
                view === k ? "bg-[var(--brand-navy)] text-white" : "text-[var(--ink-soft)] hover:bg-[var(--bg)] hover:text-[var(--ink)]")}>
              {l}{k === "chat" && totalUnread > 0 && <Badge n={totalUnread} className="ml-1.5 align-[1px]" />}
            </button>
          ))}
        </div>
        <span className="text-[12px] text-[var(--ink-soft)]">ข้อมูลตัวอย่าง · กดได้ทุกจุด · ไม่บันทึกอะไร</span>
      </div>

      {view === "home" && <HomeView unread={unread} onTopic={openTopic} />}
      {view === "topic" && <TopicView topic={TOPICS.find((t) => t.id === topicId)!} subId={subId} setSubId={setSubId} unread={unread} onChat={openChat} onBack={() => setView("home")} />}
      {view === "chat" && (
        <ChatView topic={TOPICS.find((t) => t.id === chatTopic)!} room={room} msgs={msgs} unread={unread}
          onTopic={(tid) => openChat(tid)}
          onRoom={(r) => { setRoom(r); setUnread((u) => ({ ...u, [r]: 0 })); }}
          onSend={(text) => setMsgs((m) => ({ ...m, [room]: [...(m[room] ?? []), { who: "peem", text, at: "ตอนนี้" }] }))}
          onSimulate={() => {
            const t = TOPICS.find((x) => x.id === chatTopic)!;
            const cand = roomsOf(t).filter((r) => r.id !== room && r.status !== "done");
            const target = cand.find((r) => !isGeneral(r.id))?.id ?? cand[0]!.id;
            const name = cand.find((r) => r.id === target)!.name;
            setMsgs((m) => ({ ...m, [target]: [...(m[target] ?? []), { who: "nok", text: "อัปโหลดรูปปกบทความแล้วค่ะ", at: "ตอนนี้" }] }));
            setUnread((u) => ({ ...u, [target]: (u[target] ?? 0) + 1 }));
            toast(`Nok-Waratta ส่งข้อความใน ${t.name} › ${name}`, { description: "อัปโหลดรูปปกบทความแล้วค่ะ" });
          }}
          onOpenProject={(sid) => openTopic(chatTopic, sid)}
        />
      )}
    </div>
  );
}

/* ─────────────────────────── ① หน้าแรกโปรเจกต์ ─────────────────────────── */

function HomeView({ unread, onTopic }: { unread: Record<string, number>; onTopic: (t: string, s?: string) => void }) {
  const all = [...TOPICS.flatMap((t) => t.subs), ...LOOSE];
  const tiles: [number, string, string][] = [
    [TOPICS.length, "หัวข้อ", ""],
    [all.filter((s) => s.status !== "done").length, "โปรเจกต์กำลังทำ", ""],
    [all.filter((s) => s.status === "late").length, "🔴 ล่าช้า", "text-red-600"],
    [all.filter((s) => s.status === "done").length, "✓ เสร็จเดือนนี้", "text-[var(--ink-soft)]"],
  ];
  const [showDone, setShowDone] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const qq = q.trim().toLowerCase();
  const hit = (txt: string) => !qq || txt.toLowerCase().includes(qq);
  return (
    <>
      <LabNote>
        หน้าแรกเปลี่ยนจาก &quot;การ์ดโปรเจกต์กระจัดกระจาย&quot; เป็น <b>กล่องละ 1 หัวข้อ</b> — ข้างในเรียงโปรเจกต์ของหัวข้อนั้น (มีปัญหาขึ้นก่อน)
        · โปรเจกต์ที่เสร็จแล้วไม่หาย พับไว้ท้ายกล่อง · เลขแดง 💬 = ข้อความ/ความเคลื่อนไหวที่ยังไม่อ่าน
      </LabNote>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tiles.map(([n, l, tone]) => (
          <div key={l} className="grid gap-0.5 rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3">
            <b className={cn("text-[26px] leading-tight tabular-nums", tone)}>{n}</b>
            <span className="text-[12.5px] text-[var(--ink-soft)]">{l}</span>
          </div>
        ))}
      </div>

      <label className="flex h-10 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 focus-within:border-[var(--brand-navy)]">
        <span className="text-[var(--ink-soft)]">⌕</span>
        <input id="lab-project-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาหัวข้อหรือโปรเจกต์…"
          className="h-full min-w-0 flex-1 bg-transparent text-[14px] outline-none" />
        {q && <button type="button" onClick={() => setQ("")} className="text-[12.5px] text-[var(--ink-soft)] hover:text-[var(--ink)]">ล้าง ✕</button>}
      </label>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-2">
        {TOPICS.map((t) => {
          // ค้นหา: ชื่อหัวข้อตรง = โชว์ทั้งกล่อง · ไม่ตรง = โชว์เฉพาะโปรเจกต์ที่ชื่อตรง · ไม่มีอะไรตรง = ซ่อนกล่อง
          const topicHit = hit(t.name);
          const subsShown = t.subs.filter((s) => topicHit || hit(s.name));
          if (qq && !subsShown.length) return null;
          const activeAll = subsShown.filter((s) => s.status !== "done").sort((a, b) => "late risk ok".indexOf(a.status) - "late risk ok".indexOf(b.status) || (unread[b.id] ?? 0) - (unread[a.id] ?? 0));
          // แสดง 4 โปรเจกต์แรก (มีปัญหา/มีข้อความใหม่ขึ้นก่อน) ที่เหลือพับไว้ · ตอนค้นหาโชว์ทั้งหมด
          const LIMIT = 4;
          const expanded = !!showAll[t.id] || !!qq;
          const active = expanded ? activeAll : activeAll.slice(0, LIMIT);
          const hidden = activeAll.slice(LIMIT);
          const hiddenUnread = hidden.reduce((a, s) => a + (unread[s.id] ?? 0), 0);
          const done = subsShown.filter((s) => s.status === "done");
          const worst: Status = active[0]?.status ?? "done";
          const tasks = t.subs.reduce((a, s) => a + s.tasks, 0);
          return (
            <section key={t.id} className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-0 overflow-hidden rounded-2xl border bg-[var(--bg)]",
              worst === "late" ? "border-red-300 dark:border-red-900" : "border-[var(--line)]")}>
              {/* หัวกล่อง = หัวข้อ */}
              <div className="flex items-start gap-3 border-b border-[var(--line)] bg-[var(--bg-soft)] px-4 py-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--bg)] text-xl ring-1 ring-[var(--line)]">{t.icon}</span>
                <button type="button" onClick={() => onTopic(t.id)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-2">
                    <b className="truncate text-[17px] hover:underline">{t.name}</b>
                    <Chip s={worst} />
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-[var(--ink-soft)]">
                    <span className="inline-flex items-center gap-1"><Avatar id={t.owner} size={16} />{PEOPLE[t.owner]!.name}</span>
                    <span>· {t.subs.filter((x) => x.status !== "done").length} โปรเจกต์กำลังทำ</span>
                    {done.length > 0 && <span>· เสร็จแล้ว {done.length}</span>}
                    <span>· {tasks} งาน</span>
                  </span>
                </button>
              </div>

              {/* โปรเจกต์ในหัวข้อ */}
              <ul className="m-0 grid list-none p-0">
                {active.map((s) => <SubRow key={s.id} s={s} u={unread[s.id] ?? 0} onOpen={() => onTopic(t.id, s.id)} />)}
              </ul>
              {!qq && hidden.length > 0 && (
                <button type="button" onClick={() => setShowAll((m) => ({ ...m, [t.id]: !m[t.id] }))}
                  className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-2 text-left text-[12.5px] font-semibold text-[var(--ink)] hover:bg-[var(--bg-soft)]">
                  <span className={cn("transition-transform", expanded && "rotate-180")}>▾</span>
                  {expanded ? "ย่อ เหลือ 4 โปรเจกต์" : `ดูอีก ${hidden.length} โปรเจกต์`}
                  {!expanded && hiddenUnread > 0 && <span className="inline-flex items-center gap-0.5 text-red-600">💬<Badge n={hiddenUnread} /></span>}
                  <span className="ml-auto font-normal text-[var(--ink-soft)]">หรือเปิดหัวข้อเพื่อดูทั้งหมด ›</span>
                </button>
              )}
              {done.length > 0 && (
                <div className="border-t border-[var(--line)]">
                  <button type="button" onClick={() => setShowDone((d) => ({ ...d, [t.id]: !d[t.id] }))}
                    className="flex w-full items-center gap-2 px-4 py-2 text-left text-[12.5px] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]">
                    <span className={cn("transition-transform", showDone[t.id] && "rotate-90")}>›</span>
                    ✓ เสร็จแล้ว {done.length} โปรเจกต์
                    <span className="truncate">— {done.map((d) => d.name).join(", ")}</span>
                  </button>
                  {showDone[t.id] && <ul className="m-0 grid list-none p-0">{done.map((s) => <SubRow key={s.id} s={s} u={0} onOpen={() => onTopic(t.id, s.id)} />)}</ul>}
                </div>
              )}
              <button type="button" onClick={() => toast("ตัวอย่าง: เปิดหน้าต่างสร้างโปรเจกต์ โดยเลือกหัวข้อ \"" + t.name + "\" ไว้ให้แล้ว")}
                className="border-t border-[var(--line)] px-4 py-2 text-left text-[12.5px] font-semibold text-[var(--brand-navy)] hover:bg-[var(--bg-soft)] dark:text-sky-300">
                + เพิ่มโปรเจกต์ในหัวข้อนี้
              </button>
            </section>
          );
        })}
      </div>

      {qq && !TOPICS.some((t) => hit(t.name) || t.subs.some((s) => hit(s.name))) && !LOOSE.some((s) => hit(s.name)) && (
        <p className="m-0 rounded-xl border border-dashed border-[var(--line)] py-8 text-center text-[13px] text-[var(--ink-soft)]">ไม่พบหัวข้อหรือโปรเจกต์ที่ชื่อมีคำว่า &quot;{q}&quot;</p>
      )}
      <h2 className="m-0 pt-1 text-[15px] font-bold">ยังไม่ได้จัดเข้าหัวข้อ <span className="ml-1 text-[13px] font-normal text-[var(--ink-soft)]">{LOOSE.length} — โปรเจกต์เดิมอยู่ตรงนี้ ไม่มีอะไรหาย</span></h2>
      <div className="grid gap-2 overflow-hidden rounded-2xl border border-dashed border-[var(--line)] bg-[var(--bg)]">
        <ul className="m-0 grid list-none p-0">
          {LOOSE.filter((s) => hit(s.name)).map((s) => (
            <SubRow key={s.id} s={s} u={0} onOpen={() => toast("ตัวอย่าง: เปิดหน้าโปรเจกต์เดิม")}
              extra={<button type="button" onClick={(e) => { e.stopPropagation(); toast("ตัวอย่าง: เลือกหัวข้อที่จะย้ายเข้า หรือสร้างหัวข้อใหม่"); }}
                className="h-7 shrink-0 rounded-md border border-[var(--line)] px-2 text-[12px] hover:bg-[var(--bg-soft)]">ย้ายเข้าหัวข้อ</button>} />
          ))}
        </ul>
      </div>
    </>
  );
}

function SubRow({ s, u, onOpen, extra }: { s: Sub; u: number; onOpen: () => void; extra?: React.ReactNode }) {
  const done = s.status === "done";
  return (
    <li className="border-t border-[var(--line)] first:border-t-0">
      <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && onOpen()}
        className={cn("grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-[var(--bg-soft)] sm:grid-cols-[minmax(0,1fr)_150px_auto]", done && "opacity-70")}>
        <span className="flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS[s.status].dot }} />
          <span className={cn("truncate text-[14px] font-semibold", done && "line-through decoration-[var(--ink-soft)]/50")}>{s.name}</span>
          {done && <span className="shrink-0 text-[12px] text-[var(--ink-soft)]">✓ เสร็จ {s.doneAt}</span>}
        </span>
        <span className="col-span-2 row-start-2 grid gap-1 sm:col-span-1 sm:row-start-1 sm:col-start-2">
          <span className="flex justify-between text-[11.5px] tabular-nums text-[var(--ink-soft)]"><b className="text-[var(--ink)]">{s.pct}%</b><span>{s.start} – {s.end}</span></span>
          <Bar s={s} />
        </span>
        <span className="flex items-center justify-end gap-1.5 text-[11.5px]">
          {!done && s.late > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">เลย {s.late}</span>}
          {!done && s.mine > 0 && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 font-semibold text-[var(--brand-green-dark)]">👤 {s.mine}</span>}
          {u > 0 && <span className="inline-flex items-center gap-0.5 font-semibold text-red-600">💬<Badge n={u} /></span>}
          {extra}
        </span>
      </div>
    </li>
  );
}

/* ─────────────────────────── ② หน้าหัวข้อ ─────────────────────────── */

const TASKS = [
  { name: "TOR Review รอบที่ 2", who: "peem", start: "17 พ.ย.", end: "24 พ.ย.", st: "late" },
  { name: "Developer Fix & Retest", who: "peem", start: "20 พ.ย.", end: "26 พ.ย.", st: "late" },
  { name: "User Acceptance Testing (UAT)", who: "peem", start: "23 พ.ย.", end: "27 พ.ย.", st: "late" },
  { name: "Payment Gateway", who: "peem", start: "17 พ.ย.", end: "30 พ.ย.", st: "todo" },
  { name: "Final Handover", who: "peem", start: "26 พ.ย.", end: "30 พ.ย.", st: "todo" },
  { name: "Internal Development", who: "peem", start: "1 ธ.ค.", end: "31 ธ.ค.", st: "todo" },
];
type LabTask = { name: string; who: string; start: string; end: string; st: string };
const TASKS_BY_SUB: Record<string, LabTask[]> = {
  tor: TASKS,
  pay: [
    { name: "เชื่อม 2C2P (ทดสอบ)", who: "guy", start: "24 พ.ย.", end: "30 พ.ย.", st: "done" },
    { name: "หน้าสรุปยอดก่อนจ่าย", who: "guy", start: "26 พ.ย.", end: "3 ธ.ค.", st: "done" },
    { name: "ทดสอบจ่ายผ่าน QR", who: "peem", start: "1 ธ.ค.", end: "5 ธ.ค.", st: "todo" },
    { name: "คืนเงิน / ยกเลิกการจอง", who: "guy", start: "4 ธ.ค.", end: "15 ธ.ค.", st: "todo" },
    { name: "ขึ้นระบบจริง", who: "peem", start: "16 ธ.ค.", end: "20 ธ.ค.", st: "todo" },
  ],
  seo: [
    { name: "ร่างบทความ 5 วิลล่าแรก", who: "nok", start: "20 พ.ย.", end: "28 พ.ย.", st: "done" },
    { name: "รูปปกบทความ", who: "nok", start: "28 พ.ย.", end: "5 ธ.ค.", st: "todo" },
    { name: "ตั้งค่า Search Console", who: "guy", start: "1 ธ.ค.", end: "8 ธ.ค.", st: "todo" },
    { name: "บทความชุด 2", who: "nok", start: "5 ธ.ค.", end: "15 ธ.ค.", st: "todo" },
  ],
  handover: [
    { name: "ส่งมอบรหัสผ่านทุกระบบ", who: "os", start: "1 พ.ย.", end: "15 พ.ย.", st: "done" },
    { name: "เอกสารคู่มือระบบ", who: "guy", start: "3 พ.ย.", end: "14 พ.ย.", st: "done" },
    { name: "ย้ายโดเมนและโฮสต์", who: "guy", start: "5 พ.ย.", end: "16 พ.ย.", st: "done" },
  ],
  uat: [
    { name: "ทดสอบเงินเดือนรอบ 3", who: "guy", start: "17 พ.ย.", end: "28 พ.ย.", st: "done" },
    { name: "ตรวจรายการ TOR ข้อ 1–20", who: "os", start: "20 พ.ย.", end: "5 ธ.ค.", st: "todo" },
    { name: "Form report-smartboss", who: "peem", start: "1 ธ.ค.", end: "11 ธ.ค.", st: "todo" },
  ],
  payroll: [
    { name: "แยกบริษัทในใบสลิป", who: "guy", start: "1 พ.ย.", end: "20 พ.ย.", st: "done" },
    { name: "ทดสอบรอบจริง", who: "guy", start: "21 พ.ย.", end: "27 พ.ย.", st: "done" },
  ],
};

function TopicView({ topic, subId, setSubId, unread, onChat, onBack }: {
  topic: Topic; subId: string; setSubId: (s: string) => void; unread: Record<string, number>; onChat: (tid: string, r?: string) => void; onBack: () => void;
}) {
  const sub = topic.subs.find((s) => s.id === subId);
  // เรียงแบบหน้าแรก: ล่าช้า → อาจไม่ทัน → ตามแผน (เท่ากันให้ที่มีข้อความใหม่ขึ้นก่อน) · เสร็จแล้วไว้ท้าย
  const ordered = useMemo(() => {
    const rank = (x: Sub) => "late risk ok".indexOf(x.status);
    const open = topic.subs.filter((x) => x.status !== "done").sort((a, b) => rank(a) - rank(b) || (unread[b.id] ?? 0) - (unread[a.id] ?? 0));
    return [...open, ...topic.subs.filter((x) => x.status === "done")];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic]);
  const u = (id: string) => unread[id] ?? 0;
  return (
    <>
      <LabNote>
        เข้าหัวข้อแล้วเห็น <b>dropdown เลือกโปรเจกต์ใต้ชื่อหัวข้อ</b> — ข้างในยังเป็นหน้าโปรเจกต์เดิม (ภาพรวม/รายการ/บอร์ด/ไทม์ไลน์)
        · โปรเจกต์ที่เสร็จอยู่ล่างสุดของรายการ มี ✓ บอก · ปุ่ม &quot;+ โปรเจกต์&quot; อยู่ข้าง dropdown
      </LabNote>

      <div className="grid gap-3">
        <button type="button" onClick={onBack} className="w-fit text-[13px] font-semibold text-[var(--brand-navy)] hover:underline dark:text-sky-300">‹ โปรเจกต์ทั้งหมด</button>
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--bg-soft)] text-2xl ring-1 ring-[var(--line)]">{topic.icon}</span>
          <div className="min-w-[200px] flex-1">
            <h1 className="m-0 break-words text-[24px] font-bold leading-tight">{topic.name}</h1>
            <p className="m-0 text-[12.5px] text-[var(--ink-soft)]">หัวข้อ · ผู้ดูแล {PEOPLE[topic.owner]!.name} · {topic.subs.length} โปรเจกต์ ({topic.subs.filter((s) => s.status === "done").length} เสร็จแล้ว)</p>
          </div>
          <button type="button" onClick={() => onChat(topic.id, sub?.id)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-[13px] font-semibold hover:bg-[var(--bg-soft)]">
            💬 แชท{sub ? `ห้อง ${sub.name.split(" ")[0]}` : "หัวข้อ"} <Badge n={sub ? u(sub.id) : sumUnread(roomsOf(topic), unread)} />
          </button>
        </div>

        {/* dropdown เลือกโปรเจกต์ใต้ชื่อหัวข้อ + ปุ่ม "+ โปรเจกต์" อยู่ข้างนอก */}
        <div className="flex items-center gap-2">
          <ProjectPicker ordered={ordered} subId={subId} setSubId={setSubId} u={u} />
          <button type="button" onClick={() => toast("ตัวอย่าง: สร้างโปรเจกต์ใหม่ในหัวข้อนี้")}
            className="inline-flex h-10 shrink-0 items-center rounded-lg border border-dashed border-[var(--line)] px-3 text-[13px] font-semibold text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]">+ โปรเจกต์</button>
        </div>
      </div>

      {!sub ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-2.5 sm:grid-cols-2">
            {ordered.map((s) => (
              <button key={s.id} type="button" onClick={() => setSubId(s.id)}
                className={cn("grid gap-2.5 rounded-2xl border bg-[var(--bg)] p-4 text-left transition-shadow hover:shadow-md",
                  s.status === "late" ? "border-red-300 dark:border-red-900" : "border-[var(--line)]", s.status === "done" && "opacity-70")}>
                <span className="flex items-start gap-2"><b className="min-w-0 flex-1 text-[15px] leading-snug">{s.name}</b><Chip s={s.status} /></span>
                <span className="text-[12.5px] tabular-nums text-[var(--ink-soft)]">{s.start} – {s.end} · {s.tasks} งาน{s.doneAt ? ` · เสร็จ ${s.doneAt}` : ""}</span>
                <span className="flex items-center gap-2"><b className="text-[16px] tabular-nums">{s.pct}%</b><Bar s={s} /></span>
                <span className="flex items-center gap-1.5">
                  <span className="flex -space-x-1.5">{s.people.map((p) => <Avatar key={p} id={p} />)}</span>
                  {s.late > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11.5px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">เลยกำหนด {s.late}</span>}
                  {u(s.id) > 0 && <span className="ml-auto inline-flex items-center gap-0.5 text-[12px] font-semibold text-red-600">💬<Badge n={u(s.id)} /></span>}
                </span>
              </button>
            ))}
          </div>
          <div className="grid content-start gap-2 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5">
            <b className="text-[14px]">ความเคลื่อนไหวล่าสุด <span className="font-normal text-[var(--ink-soft)]">ทุกโปรเจกต์ในหัวข้อ</span></b>
            {[
              ["guy", "Payment Gateway เฟส 2", "เพิ่มงาน \"ทดสอบจ่ายผ่าน QR\"", "08:31"],
              ["os", "TOR Acceptance", "แชท: หน้าจองผมทดสอบให้บ่ายนี้ครับ", "10:15"],
              ["nok", "SEO & Content", "ย้าย \"ร่างบทความ\" ไป เสร็จ", "เมื่อวาน"],
              ["peem", "System Handover", "ปิดโปรเจกต์ ✓ เสร็จแล้ว", "16 พ.ย."],
            ].map(([w, p, t, at], i) => (
              <div key={i} className="flex gap-2 rounded-lg px-1 py-1 text-[12.5px]">
                <Avatar id={w!} size={22} />
                <span className="min-w-0 flex-1"><b>{PEOPLE[w!]!.name}</b> <span className="text-[var(--ink-soft)]">ใน</span> <span className="font-semibold text-[var(--brand-navy)] dark:text-sky-300">{p}</span><br /><span className="text-[var(--ink-soft)]">{t}</span></span>
                <span className="shrink-0 text-[11px] text-[var(--ink-soft)]">{at}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[12.5px] text-[var(--ink-soft)]">{topic.name} ›</span>
            <h2 className="m-0 text-[20px] font-bold">{sub.name}</h2>
            <Chip s={sub.status} />
            <span className="flex w-full items-center gap-3 text-[12.5px] tabular-nums sm:ml-auto sm:w-auto text-[var(--ink-soft)]">
              {sub.start} – {sub.end} 2569
              <span className="w-28"><Bar s={sub} /></span><b className="text-[var(--ink)]">{sub.pct}%</b> เสร็จ
            </span>
          </div>
          {sub.status === "done" && (
            <p className="m-0 rounded-xl bg-[var(--bg-soft)] px-3 py-2 text-[13px] text-[var(--ink-soft)]">✓ โปรเจกต์นี้เสร็จแล้วเมื่อ {sub.doneAt} — ยังอยู่ในหัวข้อเพื่อดูย้อนหลัง งานและแชทเปิดอ่านได้ตามเดิม</p>
          )}
          <div className="flex gap-4 border-b border-[var(--line)] text-[13.5px]">
            {["ภาพรวม", "รายการ", "บอร์ด", "ไทม์ไลน์", "เพิ่มเติม ▾"].map((t, i) => (
              <span key={t} className={cn("-mb-px border-b-2 px-1 pb-2", i === 1 ? "border-[var(--brand-navy)] font-semibold text-[var(--brand-navy)] dark:border-sky-300 dark:text-sky-300" : "border-transparent text-[var(--ink-soft)]")}>{t}</span>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--bg)]">
            <table className="w-full min-w-[640px] text-[13.5px]">
              <thead className="text-left text-[12px] text-[var(--ink-soft)]">
                <tr className="border-b border-[var(--line)]"><th className="px-4 py-2.5 font-normal">งาน</th><th className="font-normal">ผู้รับผิดชอบ</th><th className="font-normal">เริ่ม</th><th className="font-normal">ส่ง</th><th className="font-normal">สถานะ</th></tr>
              </thead>
              <tbody>
                {(TASKS_BY_SUB[sub.id] ?? []).map((t) => (
                  <tr key={t.name} className={cn("border-b border-[var(--line)] last:border-0", t.st === "late" && "bg-red-50 dark:bg-red-950/25")}>
                    <td className="px-4 py-2.5 font-semibold">{t.name}</td>
                    <td><span className="inline-flex items-center gap-1.5"><Avatar id={t.who} size={20} />{PEOPLE[t.who]!.name}</span></td>
                    <td className="tabular-nums">{t.start}</td><td className="tabular-nums">{t.end}</td>
                    <td>{t.st === "late" ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11.5px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">! เลยกำหนด</span>
                      : t.st === "done" ? <span className="text-[12px] text-[var(--ink-soft)]">✓ เสร็จ</span>
                        : <span className="rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[11.5px]">○ ยังไม่เริ่ม</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

function Dot({ s }: { s: Sub }) {
  return s.status === "done" ? <span className="w-2 text-center text-[11px]">✓</span> : <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS[s.status].dot }} />;
}

/** dropdown เลือก "ภาพรวมหัวข้อ" หรือโปรเจกต์ในหัวข้อ — เลขแดงบนปุ่ม = ที่ยังไม่อ่านของโปรเจกต์อื่น */
function ProjectPicker({ ordered, subId, setSubId, u }: { ordered: Sub[]; subId: string; setSubId: (s: string) => void; u: (id: string) => number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const cur = ordered.find((s) => s.id === subId);
  const otherUnread = ordered.filter((s) => s.id !== subId).reduce((a, s) => a + u(s.id), 0);
  const [q, setQ] = useState("");
  const pick = (id: string) => { setSubId(id); setOpen(false); setQ(""); };
  const list = ordered.filter((s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="relative min-w-0 flex-1 sm:flex-none">
      <button type="button" data-project-pick onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="inline-flex h-10 w-full max-w-full items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-[14px] font-semibold hover:border-[var(--brand-navy)] sm:w-auto">
        {cur ? <Dot s={cur} /> : <span className="text-[13px]">▦</span>}
        <span className="truncate">{cur ? cur.name : "ภาพรวมหัวข้อ"}</span>
        <span className="hidden shrink-0 text-[12px] font-normal sm:inline text-[var(--ink-soft)]">({ordered.length} โปรเจกต์)</span>
        <Badge n={otherUnread} />
        <span className={cn("text-[10px] text-[var(--ink-soft)] transition-transform", open && "rotate-180")}>▼</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-20 mt-1.5 flex max-h-[min(70vh,520px)] w-[380px] max-w-[calc(100vw-32px)] flex-col rounded-xl border border-[var(--line)] bg-[var(--bg)] p-1.5 shadow-xl">
            {ordered.length > 6 && (
              <input id="lab-topic-pick-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`ค้นหาใน ${ordered.length} โปรเจกต์…`}
                className="mb-1 h-9 shrink-0 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] px-3 text-[13px] outline-none focus:border-[var(--brand-navy)]" />
            )}
            <div className="grid min-h-0 gap-0.5 overflow-y-auto overscroll-contain">
            <button type="button" onClick={() => pick("overview")}
              className={cn("flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold hover:bg-[var(--bg-soft)]", subId === "overview" && "bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]")}>
              <span className="w-4 text-center">▦</span> ภาพรวมหัวข้อ
            </button>
            <span className="px-2.5 pb-0.5 pt-1.5 text-[11.5px] text-[var(--ink-soft)]">โปรเจกต์ในหัวข้อนี้</span>
            {list.length === 0 && <span className="px-2.5 py-3 text-[12.5px] text-[var(--ink-soft)]">ไม่พบโปรเจกต์ที่ชื่อมีคำว่า &quot;{q}&quot;</span>}
            {list.map((s, i) => {
              const sel = s.id === subId;
              const firstDone = s.status === "done" && list[i - 1]?.status !== "done";
              return (
                <div key={s.id} className="grid">
                  {firstDone && <span className="mt-1 border-t border-[var(--line)] px-2.5 pb-0.5 pt-1.5 text-[11.5px] text-[var(--ink-soft)]">เสร็จแล้ว</span>}
                  <button type="button" onClick={() => pick(s.id)}
                    className={cn("flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] hover:bg-[var(--bg-soft)]",
                      sel && "bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]", s.status === "done" && !sel && "text-[var(--ink-soft)]")}>
                    <span className="grid w-4 place-items-center"><Dot s={s} /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate", u(s.id) > 0 && !sel ? "font-bold" : "font-semibold")}>{s.name}</span>
                      <span className={cn("block text-[11.5px] tabular-nums", sel ? "text-white/70" : "text-[var(--ink-soft)]")}>
                        {s.status === "done" ? `เสร็จ ${s.doneAt}` : `${s.pct}% · ${STATUS[s.status].label} · ส่ง ${s.end}`}{s.late > 0 && s.status !== "done" ? ` · เลยกำหนด ${s.late}` : ""}
                      </span>
                    </span>
                    {!sel && <Badge n={u(s.id)} />}
                  </button>
                </div>
              );
            })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ─────────────────────────── ③ แชทหัวข้อ ─────────────────────────── */

function ChatView({ topic, room, msgs, unread, onTopic, onRoom, onSend, onSimulate, onOpenProject }: {
  topic: Topic; room: string; msgs: Record<string, Msg[]>; unread: Record<string, number>; onTopic: (tid: string) => void;
  onRoom: (r: string) => void; onSend: (t: string) => void; onSimulate: () => void; onOpenProject: (sid: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [pick, setPick] = useState(false);
  const [rq, setRq] = useState("");
  const ROOMS = roomsOf(topic);
  const total = Object.values(unread).reduce((a, b) => a + b, 0);
  const cur = ROOMS.find((r) => r.id === room) ?? ROOMS[0]!;
  const others = ROOMS.filter((r) => r.id !== room && (unread[r.id] ?? 0) > 0);
  const last = (id: string) => (msgs[id] ?? []).at(-1);
  /** บรรทัดใต้ชื่อกลุ่มในรายการแชท = ห้องที่มีของใหม่ก่อน ไม่มีก็ห้องที่มีคนคุยล่าสุด */
  const previewOf = (t: Topic) => {
    const rs = roomsOf(t);
    const r = rs.find((x) => (unread[x.id] ?? 0) > 0) ?? rs.find((x) => last(x.id) && !last(x.id)!.notice) ?? rs[0]!;
    const m = last(r.id);
    return m ? `${r.name} · ${PEOPLE[m.who]!.name.split("-")[0]}: ${m.text}` : r.name;
  };
  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  return (
    <>
      <LabNote>
        แชทหัวข้อ <b>มีห้องเดียวในรายการแชท</b> ไม่หาย · ใต้ชื่อหัวข้อมี <b>dropdown เลือกห้อง</b>: ห้องรวม + ห้องละ 1 โปรเจกต์ (มีกี่โปรเจกต์ก็มีกี่ห้อง)
        · เลขแดงที่แต่ละห้อง = ข้อความ/การเพิ่มงาน/ย้ายสถานะที่ยังไม่อ่าน · เลขรวมโชว์ที่รายการแชทและกระดิ่ง · โปรเจกต์ที่เสร็จ ห้องยังอยู่ อ่านย้อนหลังได้
      </LabNote>

      <div className="flex justify-end">
        <button type="button" onClick={onSimulate} className="h-9 rounded-lg border border-dashed border-amber-500 px-3 text-[12.5px] text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40">
          ทดลอง: มีข้อความเข้าห้องอื่น
        </button>
      </div>
      {/* มือถือ: สูงพอดีจอ (เหลือที่ให้แถบเมนูล่าง) · จอใหญ่ 640px */}
      <div className="grid h-[calc(100dvh-170px)] min-h-[440px] grid-cols-[minmax(0,1fr)] overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--bg)] md:h-[640px] md:grid-cols-[300px_minmax(0,1fr)]">
        {/* รายการแชท */}
        <aside className="hidden min-h-0 flex-col border-r border-[var(--line)] md:flex">
          <div className="flex items-center gap-2 px-4 pb-2 pt-3"><b className="text-[17px]">แชท</b><Badge n={total + 7} className="bg-[var(--brand-green-dark)]" /></div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {[
              { k: "memo", icon: "🔖", name: "Keep Memo", line: "ส่งไฟล์", at: "4 พ.ย.", n: 0 },
              ...TOPICS.map((t) => ({ k: t.id, icon: t.icon, name: t.name, line: previewOf(t), at: t.id === "bpv" ? "08:45" : "เสาร์", n: sumUnread(roomsOf(t), unread), active: t.id === topic.id, topic: true })),
              { k: "os", icon: "", name: "Os-Thanonchai", line: "มอบหมายงาน \"Review project planning\"", at: "เสาร์", n: 0 },
              { k: "gl", icon: "🏠", name: "GoodLuck Land Team", line: "Nok-Waratta: ขออนุญาตแจ้ง ค่ะ…", at: "เสาร์", n: 1 },
            ].map((c) => (
              <div key={c.k} role={"topic" in c ? "button" : undefined} onClick={"topic" in c ? () => onTopic(c.k) : undefined}
                className={cn("flex items-center gap-3 px-3 py-2.5", "topic" in c && "cursor-pointer hover:bg-[var(--bg-soft)]", "active" in c && c.active && "bg-[var(--accent)] hover:bg-[var(--accent)]")}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--bg-soft)] text-lg">{c.icon || <Avatar id="os" size={44} />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1"><b className="truncate text-[14px]">{"topic" in c ? "📁 " : ""}{c.name}</b><span className="ml-auto shrink-0 text-[11px] text-[var(--ink-soft)]">{c.at}</span></span>
                  <span className="flex items-center gap-1"><span className="truncate text-[12.5px] text-[var(--ink-soft)]">{c.line}</span><Badge n={c.n} className="ml-auto shrink-0" /></span>
                </span>
              </div>
            ))}
          </div>
        </aside>

        {/* ห้องแชท */}
        <section className="flex min-h-0 min-w-0 flex-col">
          <header className="relative border-b border-[var(--line)] px-4 pb-2 pt-3">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--bg-soft)] text-lg">{topic.icon}</span>
              <div className="min-w-0 flex-1">
                <b className="block truncate text-[16px]">📁 {topic.name}</b>
                {/* dropdown เลือกห้อง ใต้ชื่อหัวข้อ */}
                <button type="button" data-room-pick onClick={() => setPick((o) => !o)} aria-expanded={pick}
                  className="mt-0.5 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] px-2.5 py-1 text-[13px] font-semibold hover:border-[var(--brand-navy)]">
                  {isGeneral(cur.id) ? "#" : cur.status === "done" ? "✓" : <span className="h-2 w-2 rounded-full" style={{ background: STATUS[cur.status!].dot }} />}
                  <span className="truncate">{cur.name}</span>
                  <Badge n={others.reduce((a, r) => a + (unread[r.id] ?? 0), 0)} />
                  <span className={cn("text-[10px] text-[var(--ink-soft)] transition-transform", pick && "rotate-180")}>▼</span>
                </button>
                <span className="ml-2 text-[12px] text-[var(--ink-soft)]">4 คน · {ROOMS.length} ห้อง</span>
                {pick && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setPick(false)} />
                    <div className="absolute inset-x-3 top-full z-20 mt-1 flex max-h-[min(60vh,460px)] sm:inset-x-auto sm:left-[68px] sm:w-[340px] flex-col rounded-xl border border-[var(--line)] bg-[var(--bg)] p-1.5 shadow-xl">
                      <span className="shrink-0 px-2 pb-1 pt-0.5 text-[11.5px] text-[var(--ink-soft)]">เลือกห้องที่จะคุย · {ROOMS.length} ห้อง</span>
                      {ROOMS.length > 6 && (
                        <input id="lab-room-search" value={rq} onChange={(e) => setRq(e.target.value)} placeholder="ค้นหาห้อง…"
                          className="mb-1 h-9 shrink-0 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] px-3 text-[13px] outline-none focus:border-[var(--brand-navy)]" />
                      )}
                      <div className="grid min-h-0 gap-0.5 overflow-y-auto overscroll-contain">
                      {/* ห้องที่มีข้อความใหม่ขึ้นก่อน (ห้องรวมอยู่บนสุดเสมอ) */}
                      {ROOMS.filter((r) => !rq.trim() || r.name.toLowerCase().includes(rq.trim().toLowerCase()))
                        .sort((a, b) => Number(isGeneral(b.id)) - Number(isGeneral(a.id)) || Number(a.status === "done") - Number(b.status === "done") || (unread[b.id] ?? 0) - (unread[a.id] ?? 0))
                        .map((r) => {
                        const n = r.id === room ? 0 : unread[r.id] ?? 0;
                        return (
                          <button key={r.id} type="button" onClick={() => { onRoom(r.id); setPick(false); setRq(""); }}
                            className={cn("flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] hover:bg-[var(--bg-soft)]",
                              r.id === room && "bg-[var(--brand-navy)] text-white hover:bg-[var(--brand-navy)]",
                              r.status === "done" && r.id !== room && "text-[var(--ink-soft)]")}>
                            <span className="grid w-4 place-items-center">{isGeneral(r.id) ? "#" : r.status === "done" ? "✓" : <span className="h-2 w-2 rounded-full" style={{ background: STATUS[r.status!].dot }} />}</span>
                            <span className="min-w-0 flex-1">
                              <span className={cn("block truncate", n > 0 ? "font-bold" : "font-semibold")}>{r.name}</span>
                              <span className={cn("block truncate text-[11.5px]", r.id === room ? "text-white/70" : "text-[var(--ink-soft)]")}>
                                {r.status === "done" ? "เสร็จแล้ว · " : ""}{last(r.id) ? `${PEOPLE[last(r.id)!.who]!.name.split("-")[0]}: ${last(r.id)!.text}` : "ยังไม่มีข้อความ"}
                              </span>
                            </span>
                            <Badge n={n} />
                          </button>
                        );
                      })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </header>

          {others.length > 0 && (
            <div className="flex items-center gap-x-2.5 overflow-x-auto whitespace-nowrap border-b border-[var(--line)] bg-red-50 px-4 py-1.5 text-[12.5px] dark:bg-red-950/30">
              <span className="shrink-0 text-red-700 dark:text-red-300">🔔 ห้องอื่นมีของใหม่:</span>
              {others.map((r) => (
                <button key={r.id} type="button" onClick={() => onRoom(r.id)} className="font-semibold text-red-700 underline-offset-2 hover:underline dark:text-red-300">
                  {r.name} ({unread[r.id]})
                </button>
              ))}
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
            {!isGeneral(cur.id) && (
              <div className="mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-[var(--bg-soft)] py-1 pl-3 pr-1 text-[12px] text-[var(--ink-soft)]">
                <span className="hidden shrink-0 sm:inline">ห้องของโปรเจกต์</span>
                <b className="min-w-0 truncate text-[var(--ink)]">{cur.name}</b>
                <button type="button" onClick={() => onOpenProject(cur.id)}
                  className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 font-semibold text-[var(--brand-navy)] hover:bg-[var(--bg)] dark:text-sky-300">เปิดโปรเจกต์ ›</button>
              </div>
            )}
            {cur.status === "done" && <p className="m-0 text-center text-[12px] text-[var(--ink-soft)]">✓ โปรเจกต์นี้เสร็จแล้ว — ห้องยังอยู่ อ่านย้อนหลังและคุยต่อได้</p>}
            {(msgs[room] ?? []).map((m, i) =>
              m.task ? (
                <TaskCard key={i} m={m} />
              ) : m.notice ? (
                <p key={i} className="m-0 mx-auto w-fit max-w-[90%] rounded-full bg-[var(--bg-soft)] px-3 py-1 text-center text-[12px] text-[var(--ink-soft)]">{m.text}</p>
              ) : m.who === "peem" ? (
                <div key={i} className="flex justify-end"><span className="max-w-[75%] rounded-2xl rounded-br-md bg-[var(--brand-navy)] px-3 py-2 text-[14px] text-white">{m.text}<span className="ml-2 text-[10.5px] opacity-60">{m.at}</span></span></div>
              ) : (
                <div key={i} className="flex items-end gap-2">
                  <Avatar id={m.who} size={30} />
                  <span className="max-w-[75%]"><span className="mb-0.5 block text-[11.5px] text-[var(--ink-soft)]">{PEOPLE[m.who]!.name}</span>
                    <span className="block rounded-2xl rounded-bl-md bg-[var(--bg-soft)] px-3 py-2 text-[14px]">{m.text}<span className="ml-2 text-[10.5px] text-[var(--ink-soft)]">{m.at}</span></span></span>
                </div>
              ),
            )}
          </div>

          <form className="flex items-center gap-2 border-t border-[var(--line)] px-3 py-2.5"
            onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { onSend(draft.trim()); setDraft(""); } }}>
            <span className="text-xl text-[var(--ink-soft)]">＋</span>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`พิมพ์ข้อความใน ${cur.name}…`}
              className="h-10 min-w-0 flex-1 rounded-full border border-[var(--line)] bg-[var(--bg-soft)] px-4 text-[14px] outline-none focus:border-[var(--brand-navy)]" />
            <button type="submit" className="h-10 rounded-full bg-[var(--brand-navy)] px-4 text-[13px] font-semibold text-white">ส่ง</button>
          </form>
        </section>
      </div>
    </>
  );
}

/** การ์ด "งานใหม่" แบบเดียวกับในแชทส่วนตัว — ขึ้นในห้องของโปรเจกต์ที่งานนั้นอยู่ */
function TaskCard({ m }: { m: Msg }) {
  const t = m.task!;
  return (
    <div className="flex items-end gap-2">
      <Avatar id={m.who} size={30} />
      <span className="grid gap-0.5">
        <span className="text-[11.5px] text-[var(--ink-soft)]">{PEOPLE[m.who]!.name}</span>
        <span className="flex items-end gap-2">
          <span className="block w-[260px] max-w-[70vw] overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)]">
            <span className="flex items-center gap-1.5 px-3 pt-2.5 text-[12.5px] text-[var(--ink-soft)]">📋 งานใหม่ <span className="rounded bg-blue-600 px-1.5 text-[11px] font-semibold text-white">Task</span>
              <span className="ml-auto truncate text-[11.5px]">ให้ {PEOPLE[t.to]!.name.split("-")[0]}</span></span>
            <b className="block px-3 pt-1.5 text-[15px] leading-snug">{m.text}</b>
            <span className="block px-3 pb-2.5 pt-0.5 text-[12px] tabular-nums text-[var(--ink-soft)]">{t.ref} · 🗓 ส่งภายใน {t.due}</span>
            <button type="button" onClick={() => toast(`ตัวอย่าง: เปิดรายละเอียดงาน ${t.ref}`)}
              className="flex w-full items-center border-t border-[var(--line)] px-3 py-2 text-left text-[13px] font-semibold text-emerald-600 hover:bg-[var(--bg)] dark:text-emerald-400">
              เปิดดูรายละเอียดงาน <span className="ml-auto">›</span>
            </button>
          </span>
          <span className="text-[10.5px] text-[var(--ink-soft)]">{m.at}</span>
        </span>
      </span>
    </div>
  );
}

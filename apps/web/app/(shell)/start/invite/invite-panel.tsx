"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import type { Rights } from "@/lib/onboarding/rights";
import { RightsList } from "@/components/shell/rights-list";
import { createStartLinkAction } from "../setup-actions";

const card = "rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-6";

export interface InviteData {
  orgName: string;
  joined: number;
  openTeamLinks: number;
  lastExpires: string | null;
  workplaceDone: boolean;
  leads: { code: string; label: string; desc: string; rights: Rights | null }[];
  staffRights: Rights | null;
}

const thDate = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "long", timeZone: "Asia/Bangkok" });

function useLink() {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const create = (role: string) =>
    start(async () => {
      setError(null);
      setLink(null);
      try {
        const res = await createStartLinkAction(role);
        if (res.ok) setLink(res.link);
        else setError(res.error);
      } catch {
        setError("สร้างลิงก์ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่");
      }
    });
  return { link, error, busy, create, clear: () => setLink(null) };
}

/** ลิงก์ + ปุ่มส่ง LINE / คัดลอก */
function LinkBox({ link, message, testid }: { link: string; message: string; testid: string }) {
  const text = `${message}\n${link}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("คัดลอกแล้ว นำไปวางในแชทได้เลย");
    } catch {
      toast.error("คัดลอกไม่ได้ กดค้างที่ลิงก์แล้วเลือกคัดลอก");
    }
  };
  return (
    <div className="mt-3 rounded-(--radius) bg-(--bg-soft) p-3" data-testid={`${testid}-box`}>
      <p className="m-0 text-sm text-(--ink)">{message}</p>
      <p className="m-0 mt-1 text-sm break-all text-(--ink) select-all" data-testid={testid}>
        {link}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <a
          href={`https://line.me/R/share?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`${testid}-line`}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-(--radius) bg-(--brand-navy) px-4 text-sm font-semibold text-white hover:brightness-110"
        >
          <MessageCircle className="h-4 w-4" aria-hidden /> ส่งทาง LINE
        </a>
        <button type="button" onClick={copy} data-testid={`${testid}-copy`} className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg) px-4 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">
          <Copy className="h-4 w-4" aria-hidden /> คัดลอกข้อความ
        </button>
      </div>
    </div>
  );
}

function TeamLink({ data }: { data: InviteData }) {
  const { link, error, busy, create } = useLink();
  return (
    <section className={card}>
      <h2 className="m-0 text-base font-semibold text-(--ink)">พนักงานทั้งทีม ใช้ลิงก์เดียว</h2>
      <p className="m-0 mt-1 text-sm text-(--ink-soft)">ส่งในกลุ่ม LINE ของที่ทำงาน แต่ละคนกดลิงก์ กรอกชื่อ และตั้งรหัสผ่านเอง ทุกคนที่ใช้ลิงก์นี้เข้ามาเป็นพนักงาน</p>
      {!data.workplaceDone && (
        <p className="m-0 mt-2 text-sm text-(--tone-warn)">
          ยังไม่ได้ปักหมุดที่ทำงาน คนที่เข้ามาจะยังลงเวลาไม่ได้{" "}
          <Link href="/start/workplace" className="font-medium underline">
            ปักหมุดก่อน
          </Link>
        </p>
      )}
      {!link && data.openTeamLinks > 0 && data.lastExpires && (
        <p className="m-0 mt-2 text-sm text-(--ink-soft)" data-testid="start-open-links">
          ลิงก์ที่สร้างไว้ยังใช้ได้ถึง {thDate(data.lastExpires)} ถ้าหาไม่เจอ สร้างใหม่ได้ ลิงก์เดิมยังใช้ได้เหมือนเดิม
        </p>
      )}
      {link ? (
        <>
          <LinkBox link={link} message={`เชิญเข้าใช้งาน SmartBoss ของ ${data.orgName} กดลิงก์แล้วกรอกชื่อของคุณ`} testid="start-link" />
          <p className="m-0 mt-3 text-sm text-(--ink-soft)">ใช้ได้ 30 วัน ไม่เกิน 200 คน อย่าส่งในกลุ่มที่มีคนนอก</p>
          <Link href="/start" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-(--brand-navy) underline">
            ส่งแล้ว กลับไปดูรายการ
          </Link>
        </>
      ) : (
        <Button type="button" onClick={() => create("STAFF")} disabled={busy} className="mt-4 h-11 w-full sm:w-auto" data-testid="start-link-create">
          {busy ? "กำลังสร้างลิงก์…" : data.openTeamLinks > 0 ? "สร้างลิงก์ใหม่" : "สร้างลิงก์สำหรับทีม"}
        </Button>
      )}
      {error && <p role="alert" className="m-0 mt-2 text-sm text-red-600">{error}</p>}
      {data.staffRights && (
        <details className="mt-3" data-testid="start-staff-rights">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium text-(--brand-navy)">พนักงานทำอะไรได้บ้าง</summary>
          <div className="mt-1 rounded-(--radius) bg-(--bg-soft) p-3">
            <RightsList rights={data.staffRights} />
          </div>
        </details>
      )}
    </section>
  );
}

function LeadLink({ data, only }: { data: InviteData; only?: string[] }) {
  const { link, error, busy, create, clear } = useLink();
  const [role, setRole] = useState<string | null>(only?.length === 1 ? only[0]! : null);
  // มาจากข้อ "มีผู้ดูแลระบบอย่างน้อย 2 คน" หรือ "ชวน Boss" = เหลือเฉพาะบทบาทที่เลือกแล้วข้อนั้นเสร็จ
  const leads = only ? only.flatMap((c) => data.leads.filter((r) => r.code === c)) : data.leads;
  const picked = leads.find((r) => r.code === role);
  return (
    <section className={card}>
      <h2 className="m-0 text-base font-semibold text-(--ink)">{only?.length === 1 && picked ? `ลิงก์สำหรับ ${picked.label}` : "หัวหน้าและคนที่ช่วยดูแลระบบ เชิญทีละคน"}</h2>
      <p className="m-0 mt-1 text-sm text-(--ink-soft)">คนกลุ่มนี้เห็นข้อมูลมากกว่าพนักงาน ลิงก์ใช้ได้ครั้งเดียว ส่งให้เจ้าตัวในแชทส่วนตัว</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {leads.map((r) => (
          <button
            key={r.code}
            type="button"
            aria-pressed={role === r.code}
            data-testid={`start-lead-${r.code}`}
            onClick={() => {
              setRole(r.code);
              clear();
            }}
            className={`cursor-pointer rounded-(--radius) border p-3 text-left ${role === r.code ? "border-(--brand-navy) ring-1 ring-(--brand-navy)" : "border-(--line) hover:bg-(--bg-soft)"}`}
          >
            <span className="block text-sm font-semibold text-(--ink)">{r.label}</span>
            <span className="block text-xs text-(--ink-soft)">{r.desc}</span>
          </button>
        ))}
      </div>
      {picked?.rights && (
        <div className="mt-3 rounded-(--radius) bg-(--bg-soft) p-3" data-testid="start-lead-rights">
          <RightsList rights={picked.rights} />
          {picked.code === "MANAGER" && <p className="m-0 mt-3 text-sm text-(--ink-soft)">เข้าร่วมแล้ว ตั้งให้เป็นหัวหน้าแผนกได้ที่หน้าตรวจรายชื่อ</p>}
        </div>
      )}
      {picked && !link && (
        <Button type="button" onClick={() => create(picked.code)} disabled={busy} className="mt-3 h-11 w-full sm:w-auto" data-testid="start-lead-create">
          {busy ? "กำลังสร้างลิงก์…" : `สร้างลิงก์สำหรับ${picked.label} 1 คน`}
        </Button>
      )}
      {picked && link && (
        <>
          <LinkBox link={link} message={`เชิญคุณเข้าใช้งาน SmartBoss ของ ${data.orgName} ในบทบาท${picked.label}`} testid="start-lead-link" />
          <p className="m-0 mt-2 text-sm text-(--ink-soft)">ใช้ได้ 1 คน ภายใน 14 วัน ใครที่ได้ลิงก์นี้ไปกดก่อนจะได้สิทธิ์นี้</p>
        </>
      )}
      {error && <p role="alert" className="m-0 mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}

export function InvitePanel({ data, only }: { data: InviteData; only?: string[] }) {
  return (
    <div className="flex flex-col gap-4">
      {data.joined > 0 && (
        <p className="m-0 text-sm text-(--ink)" data-testid="start-joined">
          เข้าร่วมแล้ว {data.joined} คน{" "}
          <Link href="/start/team" className="font-medium text-(--brand-navy) underline">
            ตรวจรายชื่อ
          </Link>
        </p>
      )}
      {only ? (
        <LeadLink key={only.join()} data={data} only={only} />
      ) : (
        <>
          <TeamLink data={data} />
          <LeadLink data={data} />
        </>
      )}
      <Link href="/admin/users/invite" className="inline-flex min-h-11 items-center self-start text-sm text-(--brand-navy) underline">
        เชิญทางอีเมล หรือยกเลิกลิงก์ที่ส่งไปแล้ว
      </Link>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import type { Rights } from "@/lib/onboarding/rights";
import { RightsList } from "@/components/shell/rights-list";
import { createStartLinkAction } from "../setup-actions";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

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

const thDate = (iso: string, en: boolean) => new Date(iso).toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "long", timeZone: "Asia/Bangkok" });

function useLink() {
  const tx = useOfficeUiTx();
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
        setError(tx.raw("k220"));
      }
    });
  return { link, error, busy, create, clear: () => setLink(null) };
}

/** ลิงก์ + ปุ่มส่ง LINE / คัดลอก */
function LinkBox({ link, message, testid }: { link: string; message: string; testid: string }) {
  const tx = useOfficeUiTx();
  const text = `${message}\n${link}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(tx.raw("k221"));
    } catch {
      toast.error(tx.raw("k222"));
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
          <MessageCircle className="h-4 w-4" aria-hidden />{tx.raw("k223")}</a>
        <button type="button" onClick={copy} data-testid={`${testid}-copy`} className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-(--radius) border border-(--line) bg-(--bg) px-4 text-sm font-semibold text-(--ink) hover:bg-(--bg-soft)">
          <Copy className="h-4 w-4" aria-hidden />{tx.raw("k224")}</button>
      </div>
    </div>
  );
}

function TeamLink({ data }: { data: InviteData }) {
  const tx = useOfficeUiTx();
  const { link, error, busy, create } = useLink();
  return (
    <section className={card}>
      <h2 className="m-0 text-base font-semibold text-(--ink)">{tx.raw("k225")}</h2>
      <p className="m-0 mt-1 text-sm text-(--ink-soft)">{tx.raw("k226")}</p>
      {!data.workplaceDone && (
        <p className="m-0 mt-2 text-sm text-(--tone-warn)">{tx.raw("k227")}{" "}
          <Link href="/start/workplace" className="font-medium underline">{tx.raw("k228")}</Link>
        </p>
      )}
      {!link && data.openTeamLinks > 0 && data.lastExpires && (
        <p className="m-0 mt-2 text-sm text-(--ink-soft)" data-testid="start-open-links">{tx.raw("k229")}{thDate(data.lastExpires, tx.en)}{tx.raw("k230")}</p>
      )}
      {link ? (
        <>
          <LinkBox link={link} message={tx("k231", { p0: String(data.orgName) })} testid="start-link" />
          <p className="m-0 mt-3 text-sm text-(--ink-soft)">{tx.raw("k232")}</p>
          <Link href="/start" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-(--brand-navy) underline">{tx.raw("k233")}</Link>
        </>
      ) : (
        <Button type="button" onClick={() => create("STAFF")} disabled={busy} className="mt-4 h-11 w-full sm:w-auto" data-testid="start-link-create">
          {busy ? tx.raw("k234") : data.openTeamLinks > 0 ? tx.raw("k235") : tx.raw("k236")}
        </Button>
      )}
      {error && <p role="alert" className="m-0 mt-2 text-sm text-red-600">{errorText(error)}</p>}
      {data.staffRights && (
        <details className="mt-3" data-testid="start-staff-rights">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium text-(--brand-navy)">{tx.raw("k237")}</summary>
          <div className="mt-1 rounded-(--radius) bg-(--bg-soft) p-3">
            <RightsList rights={data.staffRights} />
          </div>
        </details>
      )}
    </section>
  );
}

function LeadLink({ data, only }: { data: InviteData; only?: string[] }) {
  const tx = useOfficeUiTx();
  const { link, error, busy, create, clear } = useLink();
  const [role, setRole] = useState<string | null>(only?.length === 1 ? only[0]! : null);
  // มาจากข้อ "มีผู้ดูแลระบบอย่างน้อย 2 คน" หรือ "ชวน Boss" = เหลือเฉพาะบทบาทที่เลือกแล้วข้อนั้นเสร็จ
  const leads = only ? only.flatMap((c) => data.leads.filter((r) => r.code === c)) : data.leads;
  const picked = leads.find((r) => r.code === role);
  return (
    <section className={card}>
      <h2 className="m-0 text-base font-semibold text-(--ink)">{only?.length === 1 && picked ? tx("k238", { p0: String(picked.label) }) : tx.raw("k239")}</h2>
      <p className="m-0 mt-1 text-sm text-(--ink-soft)">{tx.raw("k240")}</p>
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
          {picked.code === "MANAGER" && <p className="m-0 mt-3 text-sm text-(--ink-soft)">{tx.raw("k241")}</p>}
        </div>
      )}
      {picked && !link && (
        <Button type="button" onClick={() => create(picked.code)} disabled={busy} className="mt-3 h-11 w-full sm:w-auto" data-testid="start-lead-create">
          {busy ? tx.raw("k234") : tx("k242", { p0: String(picked.label) })}
        </Button>
      )}
      {picked && link && (
        <>
          <LinkBox link={link} message={tx("k243", { p0: String(data.orgName), p1: String(picked.label) })} testid="start-lead-link" />
          <p className="m-0 mt-2 text-sm text-(--ink-soft)">{tx.raw("k244")}</p>
        </>
      )}
      {error && <p role="alert" className="m-0 mt-2 text-sm text-red-600">{errorText(error)}</p>}
    </section>
  );
}

export function InvitePanel({ data, only }: { data: InviteData; only?: string[] }) {
  const tx = useOfficeUiTx();
  return (
    <div className="flex flex-col gap-4">
      {data.joined > 0 && (
        <p className="m-0 text-sm text-(--ink)" data-testid="start-joined">{tx.raw("k245")}{data.joined}{tx.raw("k88")}{" "}
          <Link href="/start/team" className="font-medium text-(--brand-navy) underline">{tx.raw("k246")}</Link>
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
      <Link href="/admin/users/invite" className="inline-flex min-h-11 items-center self-start text-sm text-(--brand-navy) underline">{tx.raw("k247")}</Link>
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Link2, Mail, MessageCircle, RefreshCw, X } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { SectionCard, inputClass, selectClass } from "@/modules/admin/components/ui";
import { createInviteLinkAction, inviteByEmailAction, resendInviteAction, revokeInviteAction } from "./actions";
import type { EmailInviteResult } from "@/modules/admin/data/invites";
import { useLocale, useTranslations } from "next-intl";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";

interface RoleOption {
  code: string;
  label: string;
  desc: string;
  main: boolean;
}
interface InviteRow {
  id: string;
  kind: "email" | "link";
  email: string | null;
  roleLabel: string;
  departmentName: string | null;
  uses: number;
  maxUses: number;
  expiresAt: string;
}

const thDate = (iso: string, en: boolean) => new Date(iso).toLocaleDateString(en ? "en-GB" : "th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
const STATUS_TEXT: Record<EmailInviteResult["status"], string> = {
  sent: "k721",
  dev: "k722",
  "not-sent": "k723",
  exists: "k724",
  invalid: "k725",
};

async function copy(text: string, okText: string, failText: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(okText);
  } catch {
    toast.error(failText);
  }
}

/** เลือกบทบาท: 4 บทบาทหลักเป็นปุ่มใหญ่พร้อมคำอธิบาย · บทบาทอื่นอยู่ในรายการเลือก */
function RolePicker({ roles, value, onChange }: { roles: RoleOption[]; value: string; onChange: (v: string) => void }) {
  const tx = useTranslations("people.ui");
  const main = roles.filter((r) => r.main);
  const other = roles.filter((r) => !r.main);
  return (
    <div className="grid gap-2">
      <span className="text-sm font-semibold text-(--ink)">{tx.raw("k726")}</span>
      <div className="grid gap-2 sm:grid-cols-2">
        {main.map((r) => (
          <button
            key={r.code}
            type="button"
            data-testid={`invite-role-${r.code}`}
            onClick={() => onChange(r.code)}
            className={`rounded-(--radius) border p-3 text-left transition-colors ${value === r.code ? "border-(--brand-navy) bg-(--brand-navy)/5 ring-1 ring-(--brand-navy)" : "border-(--line) hover:bg-(--bg-soft)"}`}
          >
            <span className="block text-sm font-semibold text-(--ink)">{r.label}</span>
            <span className="block text-xs text-(--ink-soft)">{r.desc}</span>
          </button>
        ))}
      </div>
      {other.length > 0 && (
        <select value={other.some((r) => r.code === value) ? value : ""} onChange={(e) => e.target.value && onChange(e.target.value)} className={selectClass}>
          <option value="">{tx.raw("k727")}</option>
          {other.map((r) => (
            <option key={r.code} value={r.code}>
              {r.label}
              {r.desc ? ` — ${r.desc}` : ""}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export function InviteForms({ roles, departments, invites }: { roles: RoleOption[]; departments: { id: string; name: string }[]; invites: InviteRow[] }) {
  const tr = useOfficeUiTx();
  const tx = useTranslations("people.ui");
  const en = useLocale() === "en";
  const [tab, setTab] = useState<"link" | "email">("link");
  const [role, setRole] = useState(roles.find((r) => r.code === "STAFF")?.code ?? roles[0]?.code ?? "");
  const [dept, setDept] = useState("");
  const [days, setDays] = useState(7);
  const [maxUses, setMaxUses] = useState(30);
  const [emails, setEmails] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [results, setResults] = useState<EmailInviteResult[] | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const roleLabel = roles.find((r) => r.code === role)?.label ?? "";

  const tabBtn = (t: "link" | "email", label: string, Icon: typeof Link2) => (
    <button
      type="button"
      data-testid={`invite-tab-${t}`}
      onClick={() => setTab(t)}
      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold ${tab === t ? "bg-(--brand-navy) text-white" : "bg-(--bg-soft) text-(--ink)"}`}
    >
      <Icon className="h-4 w-4" /> {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <SectionCard title={tx.raw("k728")} description={tx.raw("k729")}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {tabBtn("link", tx.raw("k730"), Link2)}
            {tabBtn("email", tx.raw("k731"), Mail)}
          </div>

          <RolePicker roles={roles} value={role} onChange={setRole} />

          {departments.length > 0 && (
            <label className="grid gap-1 text-sm font-semibold text-(--ink)">{tx.raw("k732")}<select value={dept} onChange={(e) => setDept(e.target.value)} className={selectClass} data-testid="invite-dept">
                <option value="">{tx.raw("k733")}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {tab === "link" ? (
            <div className="grid gap-3">
              <p className="m-0 text-sm text-(--ink-soft)">{tx.raw("k734")}{roleLabel}</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-sm text-(--ink-soft)">{tx.raw("k735")}<input type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} className={inputClass} />
                </label>
                <label className="grid gap-1 text-sm text-(--ink-soft)">{tx.raw("k736")}<input type="number" min={1} max={500} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))} className={inputClass} />
                </label>
              </div>
              <div>
                <Button
                  type="button"
                  disabled={pending || !role}
                  data-testid="invite-link-create"
                  onClick={() =>
                    start(async () => {
                      const r = await createInviteLinkAction({ roleCode: role, departmentId: dept, days, maxUses });
                      if (!r.ok) toast.error(r.error);
                      else {
                        setLink(r.data);
                        toast.success(tx.raw("k737"));
                        router.refresh();
                      }
                    })
                  }
                >{tx.raw("k738")}</Button>
              </div>
              {link && (
                <div className="grid gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3" data-testid="invite-link-box">
                  <code className="break-all text-sm text-(--ink)" data-testid="invite-link">
                    {link}
                  </code>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => copy(link, tx.raw("k834"), tx.raw("k835"))}>
                      <Copy className="h-4 w-4" />{tx.raw("k739")}</Button>
                    <a
                      href={`https://line.me/R/msg/text/?${encodeURIComponent(tr("k79", { p0: String(link) }))}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-(--radius) bg-[#06C755] px-3 text-sm font-semibold text-white"
                    >
                      <MessageCircle className="h-4 w-4" />{tx.raw("k740")}</a>
                  </div>
                  <p className="m-0 text-xs text-(--ink-soft)">{tx.raw("k741")}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3">
              <label className="grid gap-1 text-sm font-semibold text-(--ink)">{tx.raw("k742")}<textarea
                  value={emails}
                  onChange={(e) => setEmails(e.target.value)}
                  rows={5}
                  placeholder={"somchai@company.com\nmanee@company.com"}
                  className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-base text-(--ink) sm:text-sm"
                  data-testid="invite-emails"
                />
              </label>
              <div>
                <Button
                  type="button"
                  disabled={pending || !role || !emails.trim()}
                  data-testid="invite-email-send"
                  onClick={() =>
                    start(async () => {
                      const r = await inviteByEmailAction({ emails, roleCode: role, departmentId: dept });
                      if (!r.ok) toast.error(r.error);
                      else {
                        setResults(r.data);
                        setEmails("");
                        toast.success(tx("k743", { p0: String(r.data.filter((x) => x.link).length) }));
                        router.refresh();
                      }
                    })
                  }
                >{tx.raw("k744")}</Button>
              </div>
              {results && (
                <ul className="m-0 grid list-none gap-2 p-0" data-testid="invite-results">
                  {results.map((r) => (
                    <li key={r.email} className="rounded-(--radius) border border-(--line) px-3 py-2 text-sm">
                      <b className="text-(--ink)">{r.email}</b> <span className="text-(--ink-soft)">· {tx.raw(STATUS_TEXT[r.status])}</span>
                      {r.link && r.status !== "sent" && (
                        <button type="button" className="ml-2 text-(--brand-navy) underline" onClick={() => copy(r.link!, tx.raw("k834"), tx.raw("k835"))}>{tx.raw("k745")}</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard title={tx("k746", { p0: String(invites.length) })} description={tx.raw("k747")}>
        {invites.length === 0 ? (
          <p className="m-0 text-sm text-(--ink-soft)">{tx.raw("k748")}</p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0" data-testid="invite-open-list">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-(--radius) border border-(--line) px-3 py-2 text-sm">
                {i.kind === "email" ? <Mail className="h-4 w-4 text-(--ink-soft)" /> : <Link2 className="h-4 w-4 text-(--ink-soft)" />}
                <span className="font-semibold text-(--ink)">{i.kind === "email" ? i.email : tx("k749", { p0: String(i.uses), p1: String(i.maxUses) })}</span>
                <span className="text-(--ink-soft)">
                  · {i.roleLabel}
                  {i.departmentName ? ` · ${i.departmentName}` : ""}{tx.raw("k750")}{thDate(i.expiresAt, en)}
                </span>
                <span className="ml-auto flex gap-1">
                  {i.kind === "email" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await resendInviteAction(i.id);
                          if (!r.ok) toast.error(r.error);
                          else toast.success(tx.raw(STATUS_TEXT[r.data.status]));
                        })
                      }
                    >
                      <RefreshCw className="h-4 w-4" />{tx.raw("k751")}</Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    data-testid="invite-revoke"
                    onClick={() =>
                      start(async () => {
                        const r = await revokeInviteAction(i.id);
                        if (!r.ok) toast.error(r.error);
                        else {
                          toast.success(tx.raw("k752"));
                          router.refresh();
                        }
                      })
                    }
                  >
                    <X className="h-4 w-4" />{tx.raw("k753")}</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

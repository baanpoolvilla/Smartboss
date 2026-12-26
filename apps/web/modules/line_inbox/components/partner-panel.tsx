"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";

import { LINE_INBOX_STATUSES, STATUS_LABELS } from "../constants";
import { api, json, type Detail, type ListData } from "./api";
import { fieldClass } from "./line-inbox";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

/** ข้อมูลพาร์ทเนอร์ สถานะ และผู้รับผิดชอบ */
export function PartnerPanel({ detail, list, onChanged }: { detail: Detail; list: ListData; onChanged: () => void }) {
  const tx = useOfficeUiTx();
  const { group, members } = detail;
  const [form, setForm] = useState({ partnerName: group.partnerName, partnerContact: group.partnerContact, partnerNote: group.partnerNote });
  const [message, setMessage] = useState("");

  async function run(init: RequestInit, done = "") {
    try {
      await api(`/api/line-inbox/${group.id}`, init);
      setMessage(done);
      onChanged();
    } catch (err) {
      setMessage(errorText((err as Error).message));
    }
  }
  const patch = (data: object, done?: string) => run(json("PATCH", data), done);
  const label = "block text-xs font-medium text-(--ink-soft)";

  return (
    <div className="space-y-3 text-sm text-(--ink)">
      <label className={label}>{tx.raw("k526")}<select className={fieldClass} value={group.status} onChange={(e) => void patch({ status: e.target.value })}>
          {LINE_INBOX_STATUSES.map((s) => (
            <option key={s} value={s}>
              {tx.label(STATUS_LABELS[s])}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>{tx.raw("k535")}<select className={fieldClass} value={group.assigneeId ?? ""} onChange={(e) => void patch({ assigneeId: e.target.value || null })}>
          <option value="">{tx.raw("k618")}</option>
          {list.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>{tx.raw("k619")}<input className={fieldClass} value={form.partnerName} maxLength={200} onChange={(e) => setForm({ ...form, partnerName: e.target.value })} />
      </label>
      <label className={label}>{tx.raw("k620")}<input className={fieldClass} value={form.partnerContact} maxLength={200} onChange={(e) => setForm({ ...form, partnerContact: e.target.value })} />
      </label>
      <label className={label}>{tx.raw("k621")}<textarea className={`${fieldClass} h-24 py-2`} value={form.partnerNote} maxLength={2000} onChange={(e) => setForm({ ...form, partnerNote: e.target.value })} />
      </label>
      <Button variant="outline" size="sm" onClick={() => void patch(form, tx.raw("k156"))}>{tx.raw("k622")}</Button>
      {message && <p className="text-(--ink-soft)">{message}</p>}
      <div className="space-y-1 border-t border-(--line) pt-3 text-(--ink-soft)">
        <p>{tx.raw("k623")}{group.name || tx.raw("k624")}</p>
        {group.memberCount > 0 && <p>{tx.raw("k625")}{group.memberCount}</p>}
        <p>{tx.raw("k626")}{new Date(group.claimedAt).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { dateStyle: "medium" })}</p>
        {members.length > 0 && <p>{tx.raw("k627")}{members.join(", ")}</p>}
      </div>
      {list.canManage && group.connected && (
        <Button
          variant="ghost"
          size="sm"
          className="text-(--danger)"
          onClick={() => {
            if (window.confirm(tx.raw("k628"))) void run({ method: "DELETE" });
          }}
        >{tx.raw("k629")}</Button>
      )}
    </div>
  );
}

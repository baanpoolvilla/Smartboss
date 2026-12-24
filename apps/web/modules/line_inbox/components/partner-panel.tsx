"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";

import { LINE_INBOX_STATUSES, STATUS_LABELS } from "../constants";
import { api, json, type Detail, type ListData } from "./api";
import { fieldClass } from "./line-inbox";

/** ข้อมูลพาร์ทเนอร์ สถานะ และผู้รับผิดชอบ */
export function PartnerPanel({ detail, list, onChanged }: { detail: Detail; list: ListData; onChanged: () => void }) {
  const { group, members } = detail;
  const [form, setForm] = useState({ partnerName: group.partnerName, partnerContact: group.partnerContact, partnerNote: group.partnerNote });
  const [message, setMessage] = useState("");

  async function run(init: RequestInit, done = "") {
    try {
      await api(`/api/line-inbox/${group.id}`, init);
      setMessage(done);
      onChanged();
    } catch (err) {
      setMessage((err as Error).message);
    }
  }
  const patch = (data: object, done?: string) => run(json("PATCH", data), done);
  const label = "block text-xs font-medium text-(--ink-soft)";

  return (
    <div className="space-y-3 text-sm text-(--ink)">
      <label className={label}>
        สถานะ
        <select className={fieldClass} value={group.status} onChange={(e) => void patch({ status: e.target.value })}>
          {LINE_INBOX_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        ผู้รับผิดชอบ
        <select className={fieldClass} value={group.assigneeId ?? ""} onChange={(e) => void patch({ assigneeId: e.target.value || null })}>
          <option value="">ยังไม่มีคนรับผิดชอบ</option>
          {list.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        ชื่อพาร์ทเนอร์
        <input className={fieldClass} value={form.partnerName} maxLength={200} onChange={(e) => setForm({ ...form, partnerName: e.target.value })} />
      </label>
      <label className={label}>
        ช่องทางติดต่อ
        <input className={fieldClass} value={form.partnerContact} maxLength={200} onChange={(e) => setForm({ ...form, partnerContact: e.target.value })} />
      </label>
      <label className={label}>
        บันทึกของทีม (พาร์ทเนอร์ไม่เห็น)
        <textarea className={`${fieldClass} h-24 py-2`} value={form.partnerNote} maxLength={2000} onChange={(e) => setForm({ ...form, partnerNote: e.target.value })} />
      </label>
      <Button variant="outline" size="sm" onClick={() => void patch(form, "บันทึกแล้ว")}>
        บันทึกข้อมูล
      </Button>
      {message && <p className="text-(--ink-soft)">{message}</p>}
      <div className="space-y-1 border-t border-(--line) pt-3 text-(--ink-soft)">
        <p>ชื่อกลุ่มใน LINE: {group.name || "ไม่ทราบ"}</p>
        {group.memberCount > 0 && <p>จำนวนคนในกลุ่ม: {group.memberCount}</p>}
        <p>เชื่อมเมื่อ: {new Date(group.claimedAt).toLocaleDateString("th-TH", { dateStyle: "medium" })}</p>
        {members.length > 0 && <p>คนที่เคยพิมพ์: {members.join(", ")}</p>}
      </div>
      {list.canManage && group.connected && (
        <Button
          variant="ghost"
          size="sm"
          className="text-(--danger)"
          onClick={() => {
            if (window.confirm("เลิกเชื่อมกลุ่มนี้? ข้อความใหม่จะไม่เข้าระบบอีก ประวัติเดิมยังดูได้")) void run({ method: "DELETE" });
          }}
        >
          เลิกเชื่อมกลุ่มนี้
        </Button>
      )}
    </div>
  );
}

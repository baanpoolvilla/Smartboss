"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Crown, ShieldAlert } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { inputClass, selectClass } from "@/modules/admin/components/ui";
import {
  cancelTransferAction,
  claimOwnershipAction,
  decideTransferAction,
  requestTransferAction,
} from "@/app/(shell)/admin/organization/owner-actions";

/** วันที่ภาษาไทยสั้น */
const thDate = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });

export interface OwnershipView {
  owner: { id: string; name: string; email: string } | null;
  pending: { id: string; toUserId: string; toName: string; fromUserId: string; fromName: string; expiresAt: string } | null;
}

/**
 * การ์ด "เจ้าของบริษัท" (13/12/2569) — หน้าข้อมูลบริษัท
 * เจ้าของ: กดโอนให้สมาชิก (ยืนยันรหัสผ่าน) · มีคำขอค้าง = ยกเลิกได้
 * บริษัทที่ยังไม่มีเจ้าของ: CEO (หรือ ADMIN ถ้าไม่มี CEO) กดรับเองได้
 */
export function OwnerCard({
  view,
  meId,
  members,
  canClaim,
  controllers,
}: {
  view: OwnershipView;
  meId: string;
  members: { id: string; name: string }[];
  canClaim: boolean;
  /** เจ้าของ + คนที่จัดการผู้ใช้ได้ ที่ยังใช้งานอยู่ */
  controllers: number;
}) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [password, setPassword] = useState("");
  const [pending, start] = useTransition();
  const iAmOwner = view.owner?.id === meId;
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? "ทำรายการไม่สำเร็จ");
      else {
        toast.success(ok);
        after?.();
      }
    });

  return (
    <div className="flex flex-col gap-3" data-testid="owner-card">
      {view.owner ? (
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Crown className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="m-0 font-semibold text-(--ink)" data-testid="owner-name">
              {view.owner.name}
              {iAmOwner && <span className="ml-2 rounded-full bg-(--bg-soft) px-2 py-0.5 text-xs font-medium text-(--ink-soft)">คุณ</span>}
            </p>
            <p className="m-0 truncate text-sm text-(--ink-soft)">{view.owner.email}</p>
          </div>
        </div>
      ) : (
        <p className="m-0 text-sm text-(--ink-soft)">บริษัทนี้ยังไม่ได้ตั้งเจ้าของ</p>
      )}

      <p className="m-0 text-sm text-(--ink-soft)">
        เจ้าของบริษัทมีได้คนเดียว จัดการได้ทุกอย่าง และเป็นคนเดียวที่โอนบริษัทให้คนอื่นได้ เจ้าของปิดบัญชีหรือถูกลบไม่ได้จนกว่าจะโอนให้คนอื่นก่อน
      </p>

      {controllers < 2 && (
        <p className="m-0 flex items-start gap-2 rounded-(--radius) bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="owner-backup-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          ตอนนี้มีคนจัดการบริษัทได้แค่คนเดียว แนะนำให้มีผู้ดูแลระบบอย่างน้อย 2 คน ถ้าคนเดียวลาออกหรือลืมรหัส บริษัทจะยังมีคนดูแลต่อได้
        </p>
      )}

      {!view.owner && canClaim && (
        <div>
          <Button type="button" size="sm" disabled={pending} data-testid="owner-claim" onClick={() => run(() => claimOwnershipAction(), "คุณเป็นเจ้าของบริษัทแล้ว")}>
            รับเป็นเจ้าของบริษัท
          </Button>
        </div>
      )}

      {view.pending && (
        <div className="rounded-(--radius) border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="owner-pending">
          รอ <b>{view.pending.toName}</b> กดยอมรับเป็นเจ้าของ (ภายใน {thDate(view.pending.expiresAt)}) · ระหว่างนี้คุณยังเป็นเจ้าของ
          {view.pending.fromUserId === meId && (
            <button type="button" disabled={pending} className="ml-2 font-semibold underline" data-testid="owner-cancel" onClick={() => run(() => cancelTransferAction(), "ยกเลิกคำขอแล้ว")}>
              ยกเลิกคำขอ
            </button>
          )}
        </div>
      )}

      {iAmOwner && !view.pending && !open && (
        <div>
          <Button type="button" size="sm" variant="outline" data-testid="owner-transfer-open" onClick={() => setOpen(true)}>
            โอนความเป็นเจ้าของ
          </Button>
        </div>
      )}

      {iAmOwner && open && (
        <div className="grid gap-3 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3" data-testid="owner-transfer-form">
          <p className="m-0 text-sm font-semibold text-(--ink)">โอนความเป็นเจ้าของให้</p>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={selectClass} data-testid="owner-transfer-to">
            <option value="">เลือกคนในบริษัท</option>
            {members.filter((m) => m.id !== meId).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <label className="grid gap-1 text-sm text-(--ink-soft)">
            ยืนยันด้วยรหัสผ่านของคุณ
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} autoComplete="current-password" data-testid="owner-transfer-password" />
          </label>
          <p className="m-0 text-xs text-(--ink-soft)">คนรับจะได้แจ้งเตือนให้กดยอมรับ เมื่อกดแล้วเขาเป็นเจ้าของทันที และคุณใช้งานต่อได้ตามบทบาทเดิม</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={pending || !to || !password}
              data-testid="owner-transfer-submit"
              onClick={() => run(() => requestTransferAction({ toUserId: to, password }), "ส่งคำขอโอนแล้ว รอคนรับกดยอมรับ", () => { setOpen(false); setPassword(""); })}
            >
              ส่งคำขอโอน
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              ยกเลิก
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** คำขอโอนที่ส่งมาหาคนที่ดูอยู่ — หน้าบัญชีของฉัน */
export function IncomingTransferCard({ id, fromName, expiresAt }: { id: string; fromName: string; expiresAt: string }) {
  const [pending, start] = useTransition();
  const decide = (accept: boolean) =>
    start(async () => {
      const r = await decideTransferAction({ id, accept });
      if (!r.ok) toast.error(r.error);
      else toast.success(accept ? "คุณเป็นเจ้าของบริษัทแล้ว" : "ปฏิเสธแล้ว");
    });
  return (
    <div className="flex flex-col gap-3 rounded-(--radius-lg) border border-amber-300 bg-amber-50 p-4" data-testid="owner-incoming">
      <p className="m-0 flex items-center gap-2 font-semibold text-amber-900">
        <Crown className="h-5 w-5" /> {fromName} ขอโอนความเป็นเจ้าของบริษัทให้คุณ
      </p>
      <p className="m-0 text-sm text-amber-900">
        เจ้าของบริษัทจัดการได้ทุกอย่าง (ผู้ใช้ สิทธิ์ โมดูล การตั้งค่า) และเป็นคนเดียวที่โอนบริษัทต่อได้ · ตอบได้ถึง {thDate(expiresAt)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} data-testid="owner-accept" onClick={() => decide(true)}>
          ยอมรับเป็นเจ้าของ
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} data-testid="owner-decline" onClick={() => decide(false)}>
          ปฏิเสธ
        </Button>
      </div>
    </div>
  );
}

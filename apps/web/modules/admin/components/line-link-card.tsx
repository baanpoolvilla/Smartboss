"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { Button } from "@smartboss/ui/components/button";
import {
  createLineInviteAction,
  lineLinkStatusAction,
  saveEmployeePhoneAction,
  unlinkLineAction,
  type LineLinkStatus,
  type LineLinkTarget,
} from "@/app/(shell)/admin/line-link-actions";
import { inputClass, SectionCard } from "@/modules/admin/components/ui";

/** การ์ดผูกบัญชี LINE — สร้างลิงก์/QR ครั้งเดียว ยกเลิกการผูก และเติมเบอร์โทรที่ใช้ยืนยัน */
export function LineLinkCard({ userId, employmentId }: LineLinkTarget) {
  const [status, setStatus] = useState<LineLinkStatus | null>(null);
  const [link, setLink] = useState<{ url: string; qr: string; until: string } | null>(null);
  const [phone, setPhone] = useState("");
  const [editPhone, setEditPhone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  const load = useCallback(async () => {
    const result = await lineLinkStatusAction({ userId, employmentId });
    if (result.ok) setStatus(result.status);
    else setError(result.error);
  }, [userId, employmentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- โหลดสถานะจากเซิร์ฟเวอร์ครั้งแรก
    void load().catch(() => setError("โหลดสถานะ LINE ไม่สำเร็จ"));
  }, [load]);

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      try {
        const result = await work();
        if (!result.ok) setError(result.error);
        await load();
      } catch {
        setError("ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง");
      }
    });

  const create = () =>
    run(async () => {
      const made = await createLineInviteAction({ userId, employmentId });
      if (!made.ok) return made;
      // รหัสอยู่หลัง # — ไม่ถูกส่งไปกับคำขอหน้าเว็บ จึงไม่ค้างในบันทึกของเซิร์ฟเวอร์
      // ใช้โดเมนหลักของระบบ (ตรงกับ endpoint ที่ลงทะเบียนกับ LINE) ไม่มีค่อยใช้โดเมนที่เปิดอยู่
      const origin = (process.env.NEXT_PUBLIC_APP_ORIGIN || window.location.origin).replace(/\/+$/, "");
      const url = `${origin}/m/link#t=${made.token}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 360, errorCorrectionLevel: "M" });
      setLink({ url, qr, until: made.expiresAt });
      setCopied(false);
      return { ok: true };
    });

  const unlink = () => {
    if (!window.confirm("ยกเลิกการผูกบัญชี LINE? คนนี้จะถูกออกจากระบบทุกอุปกรณ์")) return;
    run(async () => {
      setLink(null);
      const done = await unlinkLineAction({ userId, employmentId });
      // ช่อง LINE User ID บนหน้าเดียวกันต้องตรงกับของจริง
      if (done.ok) router.refresh();
      return done;
    });
  };

  const savePhone = () =>
    run(async () => {
      const saved = await saveEmployeePhoneAction({ userId, employmentId }, phone);
      if (saved.ok) {
        setEditPhone(false);
        setPhone("");
      }
      return saved;
    });

  const day = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });

  return (
    <SectionCard title="บัญชี LINE" description="ให้พนักงานเข้าแอปจาก LINE ได้โดยไม่ต้องจำรหัสผ่าน">
      {!status && !error && <p className="text-sm text-(--ink-soft)">กำลังโหลด…</p>}
      {error && <p className="mb-3 text-sm text-(--danger)">{error}</p>}
      {status && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-(--ink)">{status.linked ? "ผูกบัญชี LINE แล้ว" : "ยังไม่ได้ผูกบัญชี LINE"}</p>

          {status.blocked ? (
            <p className="text-sm text-(--ink-soft)">{status.blocked}</p>
          ) : (
            <>
              {!status.hasPhone && (
                <p className="text-sm text-(--warn)">
                  {status.canEditPhone
                    ? "ยังไม่มีเบอร์โทรของคนนี้ กรอกเบอร์ก่อนแล้วค่อยสร้างลิงก์"
                    : "ยังไม่มีเบอร์โทรของคนนี้ ให้ฝ่ายบุคคลเพิ่มในทะเบียนพนักงานก่อน"}
                </p>
              )}
              {status.canEditPhone && (!status.hasPhone || editPhone) && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="tel"
                    aria-label="เบอร์โทรของพนักงาน"
                    placeholder="เบอร์โทรของพนักงาน"
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={`${inputClass} max-w-60`}
                  />
                  <Button type="button" size="sm" disabled={pending || !phone.trim()} onClick={savePhone}>
                    บันทึกเบอร์
                  </Button>
                </div>
              )}
              {status.canEditPhone && status.hasPhone && !editPhone && (
                <button type="button" onClick={() => setEditPhone(true)} className="self-start text-sm text-(--ink-soft) underline">
                  แก้เบอร์โทร
                </button>
              )}
              {status.pendingUntil && !link && (
                <p className="text-sm text-(--ink-soft)">
                  มีลิงก์ที่ยังไม่ได้ใช้ หมดอายุ {day(status.pendingUntil)} ถ้าหาไม่เจอให้สร้างใหม่ ลิงก์เก่าจะใช้ไม่ได้
                </p>
              )}
            </>
          )}

          <div className="flex flex-wrap gap-2">
            {!status.blocked && (
              <Button type="button" size="sm" disabled={pending || !status.hasPhone} onClick={create}>
                {status.linked ? "สร้างลิงก์ผูกเครื่องใหม่" : "สร้างลิงก์ผูก LINE"}
              </Button>
            )}
            {status.linked && (
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={unlink}>
                ยกเลิกการผูก
              </Button>
            )}
          </div>

          {link && (
            <div className="flex flex-col items-start gap-2 rounded-(--radius) border border-(--line) p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL ที่สร้างในเครื่อง */}
              <img src={link.qr} alt="QR ผูกบัญชี LINE" width={180} height={180} className="rounded-lg bg-white p-2" />
              <p className="text-sm text-(--ink)">
                ให้พนักงานสแกนด้วยตัวสแกนในแอป LINE หรือส่งลิงก์ให้ ใช้ได้ครั้งเดียว ถึง {day(link.until)}
              </p>
              <p className="max-w-full break-all text-xs text-(--ink-soft)">{link.url}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => setError("คัดลอกไม่ได้ ให้เลือกลิงก์แล้วคัดลอกเอง"))}
              >
                {copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}
              </Button>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

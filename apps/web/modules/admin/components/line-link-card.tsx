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
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { errorText } from "@/lib/error-text";

/** การ์ดผูกบัญชี LINE — สร้างลิงก์/QR ครั้งเดียว ยกเลิกการผูก และเติมเบอร์โทรที่ใช้ยืนยัน */
export function LineLinkCard({ userId, employmentId }: LineLinkTarget) {
  const tx = useOfficeUiTx();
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
    void load().catch(() => setError(tx.raw("k551")));
  }, [load]);

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      try {
        const result = await work();
        if (!result.ok) setError(result.error);
        await load();
      } catch {
        setError(tx.raw("k552"));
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
    if (!window.confirm(tx.raw("k553"))) return;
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

  const day = (iso: string) => new Date(iso).toLocaleDateString(tx.en ? "en-GB" : "th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });

  return (
    <SectionCard title={tx.raw("k554")} description={tx.raw("k555")}>
      {!status && !error && <p className="text-sm text-(--ink-soft)">{tx.raw("k375")}</p>}
      {error && <p className="mb-3 text-sm text-(--danger)">{errorText(error)}</p>}
      {status && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-(--ink)">{status.linked ? tx.raw("k556") : tx.raw("k557")}</p>

          {status.blocked ? (
            <p className="text-sm text-(--ink-soft)">{errorText(status.blocked)}</p>
          ) : (
            <>
              {!status.hasPhone && (
                <p className="text-sm text-(--warn)">
                  {status.canEditPhone
                    ? tx.raw("k558")
                    : tx.raw("k559")}
                </p>
              )}
              {status.canEditPhone && (!status.hasPhone || editPhone) && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="tel"
                    aria-label={tx.raw("k560")}
                    placeholder={tx.raw("k560")}
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={`${inputClass} max-w-60`}
                  />
                  <Button type="button" size="sm" disabled={pending || !phone.trim()} onClick={savePhone}>{tx.raw("k561")}</Button>
                </div>
              )}
              {status.canEditPhone && status.hasPhone && !editPhone && (
                <button type="button" onClick={() => setEditPhone(true)} className="self-start text-sm text-(--ink-soft) underline">{tx.raw("k562")}</button>
              )}
              {status.pendingUntil && !link && (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k563")}{day(status.pendingUntil)}{tx.raw("k564")}</p>
              )}
            </>
          )}

          <div className="flex flex-wrap gap-2">
            {!status.blocked && (
              <Button type="button" size="sm" disabled={pending || !status.hasPhone} onClick={create}>
                {status.linked ? tx.raw("k565") : tx.raw("k566")}
              </Button>
            )}
            {status.linked && (
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={unlink}>{tx.raw("k567")}</Button>
            )}
          </div>

          {link && (
            <div className="flex flex-col items-start gap-2 rounded-(--radius) border border-(--line) p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL ที่สร้างในเครื่อง */}
              <img src={link.qr} alt={tx.raw("k568")} width={180} height={180} className="rounded-lg bg-white p-2" />
              <p className="text-sm text-(--ink)">{tx.raw("k569")}{day(link.until)}
              </p>
              <p className="max-w-full break-all text-xs text-(--ink-soft)">{link.url}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => setError(tx.raw("k570")))}
              >
                {copied ? tx.raw("k571") : tx.raw("k572")}
              </Button>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

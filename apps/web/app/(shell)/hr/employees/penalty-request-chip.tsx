"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "@/components/module/dialog";
import type { PenaltyEvidence } from "@/modules/report_task/lib/penalty-evidence";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useLocale, useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
import { enDateText } from "@/lib/en-date-text";
/**
 * ชิป "ไม่ส่งรายงานประจำวัน -2 ×14" ที่กดได้ — แทนที่ span เดิมของหมวด
 * report_missed/report_late เท่านั้น (หมวดอื่นยังเป็นชิปธรรมดา ไม่ใช่ทุกหมวด
 * ที่รองรับการขอแก้ไข ณ ตอนนี้) เปิดไดอะล็อกให้เลือกว่า "ครั้งไหน" (หน้าคะแนน
 * โชว์แค่ยอดรวมต่อหมวด ไม่ได้แยกรายครั้ง — ต้องดึงจาก
 * /api/report-task/reports/penalty-events มาให้เลือกอีกที) แล้วยื่นคำร้อง
 *
 * อนุมัติ/ไม่อนุมัติทำที่หน้า /report-task/penalty-requests (CEO เท่านั้น) —
 * อนุมัติแล้วคืนคะแนนทันที ไม่ต้องส่งรายงานซ้ำ
 */
export function PenaltyRequestChip({
  userId,
  category,
  label,
  points,
  count,
}: {
  userId: string;
  category: "report_missed" | "report_late";
  label: string;
  points: number;
  count: number;
}) {
  const tx = useTranslations("people.ui");
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border border-(--line) px-2 py-0.5 text-[11px] text-(--ink-soft) hover:border-(--app) hover:text-(--ink) transition-colors"
        title={tx.raw("k531")}
      >
        {label} <span style={{ color: "var(--danger)" }}>{points}</span>
        {count > 1 ? ` ×${count}` : ""}
      </button>
      {open && (
        <PenaltyRequestDialog
          userId={userId}
          category={category}
          categoryLabel={label}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export interface PenaltyEventItem {
  refId: string;
  points: number;
  day: string | null;
  topicName: string;
  roundLabel: string;
  hasPendingRequest: boolean;
  /** คืนคะแนนไปแล้ว (อนุมัติคำร้อง หรือระบบคืนเอง) — มีเฉพาะตอนขอ includeResolved=1 */
  restored?: boolean;
  /** สถานะคำร้องล่าสุดของรอบนี้ */
  requestStatus?: "pending" | "approved" | "rejected" | "closed" | null;
  /** ยื่นคำร้องได้ไหม — ได้ถึงวันตัดรอบเกรดของรอบที่โดนหัก (penalty-request-window.ts) · ไม่มีค่า = ถือว่าได้ */
  requestOpen?: boolean;
  /** ห้อง รอบ กำหนดส่ง และเวลาโพสต์จริง — มีเฉพาะปุ่มบนแถวในหน้า "คะแนนของฉัน" */
  evidence?: PenaltyEvidence | null;
  /** ส่งย้อนหลังได้ถึงเมื่อไหร่ เช่น "25 พ.ย. 23:59" */
  retroDeadlineText?: string;
}

/**
 * ไดอะล็อกยื่นคำร้อง — ใช้ 2 แบบ:
 *   1. ไม่ส่ง `fixedItem` มา (จากชิปรวม) → ดึงรายการที่ยัง active ของหมวดนั้น
 *      มาให้เลือกว่า "ครั้งไหน" ก่อน (หน้าคะแนนโชว์แค่ยอดรวม ไม่ได้แยกรายครั้ง)
 *   2. ส่ง `fixedItem` มา (จากปุ่ม "ขอแก้ไข" บนแถวที่เจาะจงอยู่แล้ว เช่นหน้า
 *      "คะแนนของฉัน") → ข้ามขั้นเลือก ไปตรงเลือกประเภท+เหตุผลเลย
 */
export function PenaltyRequestDialog({
  userId,
  category,
  categoryLabel,
  fixedItem,
  onClose,
}: {
  userId: string;
  category: "report_missed" | "report_late";
  categoryLabel: string;
  fixedItem?: PenaltyEventItem;
  onClose: () => void;
}) {
  const tx = useTranslations("people.ui");
  const en = useLocale() === "en";
  const ceo = useCeoTitle();
  const [loading, setLoading] = useState(!fixedItem);
  const [items, setItems] = useState<PenaltyEventItem[]>(fixedItem ? [fixedItem] : []);
  const [selectedRefId, setSelectedRefId] = useState<string | null>(fixedItem?.refId ?? null);
  // ส่งสาย = ส่งไปแล้ว ไม่มีอะไรให้ส่งย้อนหลัง — ขอยกเลิกการหักอย่างเดียว อนุมัติแล้วคืนคะแนนทันที
  const isLate = category === "report_late";
  const [type, setType] = useState<"retroactive" | "waive">(isLate ? "waive" : "retroactive");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (fixedItem) return; // เจาะจงมาแล้ว ไม่ต้องดึงรายการทั้งหมด
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/report-task/reports/penalty-events?userId=${userId}&category=${category}`);
        const data = (await res.json()) as { items?: PenaltyEventItem[] };
        if (!cancelled) setItems(data.items ?? []);
      } catch {
        if (!cancelled) setError(tx.raw("k532"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, category, fixedItem]);

  async function submit() {
    if (!selectedRefId || !reason.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/report-task/reports/penalty-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, refId: selectedRefId, type, reason }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? tx.raw("k533"));
        return;
      }
      setDone(true);
    } catch {
      setError(tx.raw("k534"));
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <Modal title={tx.raw("k535")} onClose={onClose} actions={<Button onClick={onClose}>{tx.raw("k116")}</Button>}>
        <p className="text-sm text-(--ink)">{tx.raw("k536")}{ceo}{tx.raw("k537")}</p>
      </Modal>
    );
  }

  const selectable = items.filter((i) => !i.hasPendingRequest && i.requestOpen !== false);

  return (
    <Modal
      title={tx("k538", { p0: String(categoryLabel) })}
      onClose={onClose}
      wide
      actions={
        <>
          <Button variant="outline" onClick={onClose}>{tx.raw("k20")}</Button>
          <Button onClick={submit} disabled={!selectedRefId || !reason.trim() || submitting}>
            {submitting ? tx.raw("k539") : tx("k540", { p0: String(ceo) })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {fixedItem?.evidence ? (
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm">
            <dt className="text-(--ink-soft)">{tx.raw("k541")}</dt>
            <dd className="m-0 min-w-0">
              {fixedItem.evidence.roomName}
              {fixedItem.evidence.roundLabel ? tx("k542", { p0: String(fixedItem.evidence.roundLabel) }) : ""}
            </dd>
            {fixedItem.evidence.dueText && (
              <>
                <dt className="text-(--ink-soft)">{tx.raw("k543")}</dt>
                <dd className="m-0 min-w-0">
                  {enDateText(fixedItem.evidence.dueText, en)}
                  {!isLate && fixedItem.evidence.closeTime ? tx("k544", { p0: String(fixedItem.evidence.closeTime) }) : ""}
                </dd>
              </>
            )}
            <dt className="text-(--ink-soft)">{tx.raw("k545")}</dt>
            <dd className="m-0 min-w-0">
              {fixedItem.evidence.post ? (
                <>
                  <b>{fixedItem.evidence.post.text}</b>
                  {fixedItem.evidence.post.lateText ? tx("k546", { p0: String(fixedItem.evidence.post.lateText) }) : ""}
                  {" · "}
                  <Link href={fixedItem.evidence.post.href} className="font-medium text-(--brand-navy) underline">{tx.raw("k547")}</Link>
                </>
              ) : (
                tx.raw("k548")
              )}
            </dd>
            <dt className="text-(--ink-soft)">{tx.raw("k549")}</dt>
            <dd className="m-0 font-mono" style={{ color: "var(--danger)" }}>
              {fixedItem.points}
            </dd>
          </dl>
        ) : fixedItem ? (
          <div className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm">
            <span className="text-(--ink)">
              {fixedItem.topicName} · {fixedItem.roundLabel} · {fixedItem.day ?? "-"}
            </span>{" "}
            <span className="font-mono" style={{ color: "var(--danger)" }}>
              {fixedItem.points}
            </span>
          </div>
        ) : loading ? (
          <p className="text-sm text-(--ink-soft)">{tx.raw("k550")}</p>
        ) : selectable.length === 0 ? (
          <p className="text-sm text-(--ink-soft)">{tx.raw("k551")}</p>
        ) : (
          <div>
            <div className="mb-1.5 text-sm font-medium text-(--ink)">{tx.raw("k552")}</div>
            <div className="flex flex-col gap-1.5">
              {selectable.map((item) => (
                <label
                  key={item.refId}
                  className="flex cursor-pointer items-center gap-2.5 rounded-(--radius) border border-(--line) px-3 py-2 text-sm hover:bg-(--bg-soft) has-checked:border-(--app)"
                >
                  <input
                    type="radio"
                    name="refId"
                    checked={selectedRefId === item.refId}
                    onChange={() => setSelectedRefId(item.refId)}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {item.topicName} · {item.roundLabel} · {item.day ?? "-"}
                  </span>
                  <span className="shrink-0 font-mono" style={{ color: "var(--danger)" }}>
                    {item.points}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-1.5 text-sm font-medium text-(--ink)">{tx.raw("k553")}</div>
          <div className="flex flex-col gap-1.5">
            {!isLate && (
            <label className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) px-3 py-2 text-sm has-checked:border-(--app)">
              <input
                type="radio"
                name="type"
                className="mt-0.5"
                checked={type === "retroactive"}
                onChange={() => setType("retroactive")}
              />{tx.raw("k554")}</label>
            )}
            <label className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) px-3 py-2 text-sm has-checked:border-(--app)">
              <input
                type="radio"
                name="type"
                className="mt-0.5"
                checked={type === "waive"}
                onChange={() => setType("waive")}
              />
              {isLate ? tx.raw("k555") : tx.raw("k556")}
            </label>
          </div>
        </div>

        {!isLate && type === "retroactive" && fixedItem?.evidence && (
          <div className="rounded-(--radius) bg-[#eef3ff] px-3 py-2 text-xs text-[#1e3a8a]">
            <div className="font-semibold">{tx.raw("k557")}</div>
            <ol className="m-0 list-decimal pl-4">
              <li>{ceo}{tx.raw("k558")}</li>
              <li>{tx.raw("k559")}{fixedItem.evidence.roomName}</li>
              <li>{tx.raw("k560")}{fixedItem.retroDeadlineText ?? tx.raw("k561")}{tx.raw("k562")}{Math.abs(fixedItem.points)}{tx.raw("k563")}</li>
            </ol>
          </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">{tx.raw("k151")}</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/30"
            placeholder={tx("k564", { p0: String(ceo) })}
          />
        </label>

        {error && <p className="text-sm" style={{ color: "var(--danger)" }}>{errorText(error)}</p>}
      </div>
    </Modal>
  );
}

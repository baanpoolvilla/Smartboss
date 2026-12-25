"use client";

import { useState } from "react";
import { Button } from "@smartboss/ui/components/button";
import { Field, Pill, inputClass } from "@/modules/hr/components/ui";
import { formatDate, formatTime } from "@/modules/hr/lib/labels";
import type { AttendanceCorrection, Employment } from "@/modules/hr/lib/api";
import {
  approveAttendanceCorrectionAction,
  rejectAttendanceCorrectionAction,
  requestManualAttendanceAction,
} from "../../actions";
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";

const STAGE_LABEL: Record<AttendanceCorrection["approval_stage"], { text: string; tone: string }> = {
  AWAITING_FIRST_APPROVAL: { text: "รอผู้จัดการคนที่ 1", tone: "var(--tone-warn)" },
  AWAITING_SECOND_APPROVAL: { text: "รอผู้จัดการคนที่ 2 (ต้องคนละคนกับคนแรก)", tone: "var(--tone-warn)" },
  APPROVED: { text: "อนุมัติครบแล้ว", tone: "var(--tone-ok)" },
  REJECTED: { text: "ถูกปฏิเสธ", tone: "var(--tone-danger)" },
  CANCELLED: { text: "ยกเลิก", tone: "var(--tone-muted)" },
};

/** วันที่มีปัญหาของพนักงานหนึ่งคน — มาจาก home-corrections.tsx */
export interface AttendanceIssue {
  day: string;
  kind: "late" | "absent" | "no_in" | "no_out";
  intent: "CLOCK_IN" | "CLOCK_OUT";
  label: string;
  /** เวลาเข้าที่ระบบจับได้ (กรณีสาย) */
  actualIn?: string;
}

const INTENT_LABEL: Record<string, string> = {
  CLOCK_IN: "เข้างาน",
  CLOCK_OUT: "ออกงาน",
};

export function StageBadge({ stage }: { stage: AttendanceCorrection["approval_stage"] }) {
  const tx = useTranslations("hr");
  const { tone } = STAGE_LABEL[stage];
  return <Pill tone={tone}>{tx(`stage.${stage}`)}</Pill>;
}

/**
 * แถบขั้นตอนอนุมัติ — ผู้ขอ → อนุมัติคนที่ 1 → อนุมัติคนที่ 2 เห็นความคืบหน้า
 * เป็นภาพแทนข้อความ "ยังไม่มี" ที่อ่านแล้วไม่รู้ว่าใกล้เสร็จแค่ไหน (สเปคข้อ 4.2)
 */
function ApprovalStepper({ correction }: { correction: AttendanceCorrection }) {
  const tx = useTranslations("hr");
  const rejected = correction.status === "REJECTED" || correction.status === "CANCELLED";
  const step =
    correction.approval_stage === "AWAITING_FIRST_APPROVAL"
      ? 0
      : correction.approval_stage === "AWAITING_SECOND_APPROVAL"
        ? 1
        : 2;
  const dots: { label: string; done: boolean }[] = [
    { label: tx.raw("k260"), done: true },
    { label: tx.raw("k261"), done: step >= 1 },
    { label: tx.raw("k262"), done: step >= 2 && !rejected },
  ];
  return (
    <div className="flex items-center gap-1.5 text-[11px]">
      {dots.map((d, i) => (
        <span key={d.label} className="flex items-center gap-1.5">
          <span className="flex items-center gap-1">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: rejected && i === dots.length - 1
                  ? "var(--tone-danger)"
                  : d.done
                    ? "var(--tone-ok)"
                    : "var(--line)",
              }}
            />
            <span className={d.done ? "text-(--ink)" : "text-(--ink-faint,var(--ink-soft))"}>
              {d.label}
            </span>
          </span>
          {i < dots.length - 1 && <span className="h-px w-4 bg-(--line)" aria-hidden />}
        </span>
      ))}
    </div>
  );
}

/**
 * สรุปเดิม/ใหม่แบบตรงไปตรงมา — แสดงเฉพาะสิ่งที่ API ให้มาจริง ไม่เดา/ไม่แต่งค่า
 * ผลกระทบต่อคะแนน (เช่น "+5") เพราะสูตรคะแนนเป็นค่าตั้งค่าต่อบริษัท ไม่ใช่ค่าคงที่
 * ที่หน้านี้จะรู้ล่วงหน้าได้ (ดูกฎ "ห้าม hard code" ของโปรเจกต์)
 */
function CorrectionDiff({ correction }: { correction: AttendanceCorrection }) {
  const tx = useTranslations("hr");
  const after =
    correction.adjustment_type === "IGNORE_EVENT"
      ? tx.raw("k263")
      : `${(INTENT_LABEL[correction.event_intent ?? ""] ? tx(`intent.${correction.event_intent}`) : correction.adjustment_type)}${
          correction.punch_at ? ` ${formatTime(correction.punch_at)}` : ""
        }`;
  const before = correction.adjustment_type === "ADD_PUNCH" ? tx.raw("k264") : tx.raw("k265");

  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-xs">
      <span><span className="text-(--ink-soft)">{tx.raw("k266")}</span> {before}</span>
      <span><span className="text-(--ink-soft)">{tx.raw("k267")}</span> <strong className="text-(--ink)">{after}</strong></span>
    </div>
  );
}

export function ManualAttendanceForm({
  employees,
  selfEmploymentId,
  issues = {},
  initialDate,
  initialIntent,
  onSubmitted,
}: {
  employees: Employment[];
  /** พนักงานยื่นให้ตัวเอง — ไม่มีช่องเลือกพนักงาน (action ฝั่ง server ล็อกเป็นของตัวเองอีกชั้น) */
  selfEmploymentId?: string;
  issues?: Record<string, AttendanceIssue[]>;
  /** เปิดจากแถวที่โดนหักในหน้า "คะแนนของฉัน" — กรอกวันที่/ประเภทไว้ให้ */
  initialDate?: string;
  initialIntent?: "CLOCK_IN" | "CLOCK_OUT";
  /** มี = ส่งแล้วเรียกกลับ (ปิดหน้าต่าง) และโชว์ข้อผิดพลาดในฟอร์มเอง แทนหน้า error */
  onSubmitted?: () => void;
}) {
  const tx = useTranslations("hr");
  const [employmentId, setEmploymentId] = useState(selfEmploymentId ?? "");
  const [workDate, setWorkDate] = useState(initialDate ?? "");
  const [intent, setIntent] = useState<"CLOCK_IN" | "CLOCK_OUT">(initialIntent ?? "CLOCK_IN");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const personIssues = employmentId ? (issues[employmentId] ?? []) : [];
  const action = onSubmitted
    ? async (fd: FormData) => {
        setSubmitError(null);
        try {
          await requestManualAttendanceAction(fd);
          onSubmitted();
        } catch (err) {
          setSubmitError(err instanceof Error ? err.message : tx.raw("k268"));
        }
      }
    : requestManualAttendanceAction;

  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
      {selfEmploymentId ? (
        <input type="hidden" name="employment_id" value={selfEmploymentId} />
      ) : (
        <Field label={tx.raw("k269")}>
          <select
            name="employment_id"
            required
            className={inputClass}
            value={employmentId}
            onChange={(e) => {
              setEmploymentId(e.target.value);
              setWorkDate("");
            }}
          >
            <option value="">{tx.raw("k270")}</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.employee_code} · {employee.full_name}
              </option>
            ))}
          </select>
        </Field>
      )}

      {employmentId && (
        <div className="sm:col-span-6">
          <p className="mb-1.5 text-xs font-medium text-(--ink-soft)">
            {personIssues.length > 0
              ? tx.raw("k271")
              : tx.raw("k272")}
          </p>
          {personIssues.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {personIssues.map((issue) => {
                const selected = workDate === issue.day && intent === issue.intent;
                return (
                  <button
                    key={`${issue.day}-${issue.kind}`}
                    type="button"
                    onClick={() => {
                      setWorkDate(issue.day);
                      setIntent(issue.intent);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      selected
                        ? "border-(--app-strong) bg-(--app-strong) text-white"
                        : "border-(--line) bg-(--bg) text-(--ink) hover:bg-(--bg-soft)"
                    }`}
                  >
                    {formatDate(issue.day, tx.raw("lang") === "en")} · {issue.label}
                    {issue.actualIn ? tx("k273", { p0: formatTime(issue.actualIn) }) : ""}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <Field label={tx.raw("k274")}>
        {/* max = วันนี้: กันพิมพ์ปี พ.ศ. (2569) ลงช่องที่เป็น ค.ศ. — ได้วันที่ในอีก 543 ปี ซึ่งไม่มีผลกับวันจริง */}
        <input
          type="date"
          name="work_date"
          required
          value={workDate}
          onChange={(e) => setWorkDate(e.target.value)}
          max={new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date())}
          className={inputClass}
        />
      </Field>

      <Field label={tx.raw("k275")}>
        <input type="time" name="time" required className={inputClass} />
      </Field>

      <Field label={tx.raw("k276")}>
        <select
          name="event_intent"
          required
          className={inputClass}
          value={intent}
          onChange={(e) => setIntent(e.target.value === "CLOCK_OUT" ? "CLOCK_OUT" : "CLOCK_IN")}
        >
          <option value="CLOCK_IN">{tx.raw("k277")}</option>
          <option value="CLOCK_OUT">{tx.raw("k278")}</option>
        </select>
      </Field>

      <Field label={tx.raw("k279")} hint={tx.raw("k280")}>
        <input
          name="reason"
          required
          maxLength={500}
          placeholder={tx.raw("k281")}
          className={inputClass}
        />
      </Field>

      <div className="flex items-end">
        <Button type="submit">{tx.raw("k282")}</Button>
      </div>

      {submitError && (
        <p className="text-sm sm:col-span-6" style={{ color: "var(--danger)" }}>
          {errorText(submitError)}
        </p>
      )}

      <p className="text-xs text-(--ink-soft) sm:col-span-6">
        {selfEmploymentId ? (
          <>{tx.raw("k283")}</>
        ) : (
          <>{tx.raw("k284")}<strong>{tx.raw("k285")}</strong>{tx.raw("k286")}</>
        )}
      </p>
    </form>
  );
}

/**
 * การ์ดต่อหนึ่งคำขอ — แยกฟอร์มอนุมัติกับปฏิเสธออกจากกันเป็นคนละ `<form>`
 * (เหตุผลเดียวกับ SiteEditCard: เลี่ยงการแชร์ input ข้ามปุ่ม submit ในฟอร์มเดียว
 * ซึ่งเป็นแหล่งบั๊กที่โปรเจกต์นี้เคยเจอมาแล้ว — และเหตุผลอนุมัติ/ปฏิเสธก็เป็น
 * ข้อความคนละความหมายกันจริง ๆ ด้วย ไม่ใช่แค่กันบั๊ก)
 */
export function CorrectionCard({
  correction,
  canDecide = true,
}: {
  correction: AttendanceCorrection;
  /** false = ผู้ขอมาดูสถานะของตัวเอง ไม่มีปุ่มอนุมัติ/ปฏิเสธ */
  canDecide?: boolean;
}) {
  const tx = useTranslations("hr");
  const [showApprove, setShowApprove] = useState(false);
  const [showReject, setShowReject] = useState(false);
  const pending =
    correction.approval_stage === "AWAITING_FIRST_APPROVAL" ||
    correction.approval_stage === "AWAITING_SECOND_APPROVAL";

  return (
    <div className="rounded-(--radius) border border-(--line) p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-(--ink)">
            {correction.full_name}{" "}
            <span className="font-mono text-[11px] text-(--ink-soft)">
              {correction.employee_code}
            </span>
          </p>
          <p className="text-sm text-(--ink-soft)">
            {formatDate(correction.work_date, tx.raw("lang") === "en")} ·{" "}
            {(INTENT_LABEL[correction.event_intent ?? ""] ? tx(`intent.${correction.event_intent}`) : correction.adjustment_type)}
            {correction.punch_at && tx("k287", { p0: formatTime(correction.punch_at) })}
          </p>
        </div>
        <StageBadge stage={correction.approval_stage} />
      </div>

      <div className="mt-3">
        <ApprovalStepper correction={correction} />
      </div>

      <CorrectionDiff correction={correction} />

      <p className="mt-2 text-sm text-(--ink)">{correction.reason}</p>

      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs text-(--ink-soft) sm:grid-cols-3">
        <div>{tx.raw("k288")}{correction.requested_by_name ?? "—"}</div>
        <div>{tx.raw("k289")}{correction.first_approved_by_name ?? tx.raw("k290")}</div>
        {/* บริษัทที่ตั้งผู้อนุมัติไว้คนเดียวไม่มีคนที่ 2 เลย — โชว์ "ยังไม่มี" ค้างไว้
            ทำให้ดูเหมือนคำขอยังไม่เสร็จทั้งที่อนุมัติจบแล้ว */}
        {(correction.second_approved_by_name !== null ||
          correction.approval_stage === "AWAITING_SECOND_APPROVAL") && (
          <div>{tx.raw("k291")}{correction.second_approved_by_name ?? tx.raw("k292")}</div>
        )}
      </dl>
      {correction.status === "REJECTED" && correction.rejection_reason && (
        <p className="mt-2 text-xs text-(--tone-danger)">{tx.raw("k293")}{correction.rejected_by_name ?? "—"}): {correction.rejection_reason}
        </p>
      )}

      {pending && canDecide && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setShowApprove((v) => !v)}>{tx.raw("k294")}</Button>
          <Button type="button" variant="outline" onClick={() => setShowReject((v) => !v)}>{tx.raw("k295")}</Button>
        </div>
      )}

      {showApprove && (
        <form
          action={approveAttendanceCorrectionAction}
          className="mt-2 flex flex-col gap-2 rounded-(--radius) bg-(--bg-soft) p-2 sm:flex-row"
        >
          <input type="hidden" name="adjustment_id" value={correction.id} />
          <input
            name="reason"
            required
            maxLength={500}
            placeholder={tx.raw("k296")}
            className={`${inputClass} h-9`}
          />
          <Button type="submit" className="shrink-0">{tx.raw("k297")}</Button>
        </form>
      )}

      {showReject && (
        <form
          action={rejectAttendanceCorrectionAction}
          className="mt-2 flex flex-col gap-2 rounded-(--radius) bg-(--bg-soft) p-2 sm:flex-row"
        >
          <input type="hidden" name="adjustment_id" value={correction.id} />
          <input
            name="reason"
            required
            maxLength={500}
            placeholder={tx.raw("k298")}
            className={`${inputClass} h-9`}
          />
          <Button type="submit" variant="danger" className="shrink-0">{tx.raw("k299")}</Button>
        </form>
      )}
    </div>
  );
}

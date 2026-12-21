"use client";

import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { SubmitButton } from "./submit-button";
import { PmRulesNote } from "./pm-rules-note";
import { fmtThaiDate } from "@/modules/maintenance/lib/format";
import { pmRepeatLabel, roundDueAt, roundOpensOn, ymd } from "@/modules/maintenance/lib/pm-rounds";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";

import { useEffect, useRef, useState } from "react";
import { PmDatePicker, mdShort } from "./pm-date-picker";
import { firstLockedRound } from "@/modules/maintenance/lib/pm-schedule";
import { Card } from "@smartboss/ui/components/card";
import { AssigneeAndCc, MultiPicker, type PickOption } from "./multi-picker";

const inputClass =
  "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

export interface PmAssetOption {
  id: string;
  name: string;
  propertyId: string;
  propertyName: string;
}

/**
 * ฟอร์มสร้าง PM — port จาก _showCreatePmDialog
 * เลือกอุปกรณ์ได้หลายชิ้น (สร้าง 1 แผน/อุปกรณ์) หรือผูกกับบ้านอย่างเดียว
 */
export function PmForm({
  action,
  properties,
  assets,
  users,
  frequencies,
  roundOptions,
  defaultPropertyId,
  defaultAssetId,
  leadDays,
  missedPoints,
}: {
  action: (formData: FormData) => void | Promise<void>;
  properties: PickOption[];
  assets: PmAssetOption[];
  users: PickOption[];
  frequencies: { value: string; label: string }[];
  /**
   * ความถี่ → ตัวเลือกจำนวนรอบต่อปีที่ให้ผลต่างจากแบบต่อเนื่องจริง ๆ
   * ลิสต์ว่าง = ความถี่นี้กำหนดรอบต่อปีไม่ได้
   */
  roundOptions: Record<string, number[]>;
  defaultPropertyId?: string;
  defaultAssetId?: string;
  leadDays: number;
  /** คะแนนต่อรอบที่เลยกำหนด จากการตั้งค่าของบริษัท */
  missedPoints: number;
}) {
  const [mode, setMode] = useState<
    "continuous" | "yearlyRounds" | "limitedCount"
  >("continuous");
  const [frequency, setFrequency] = useState("monthly");
  // ตามความถี่ (แบบเดิม) หรือเลือกวันเองจากปฏิทิน — เลือกวันเองใช้ได้กับ "ทำต่อเนื่อง" เท่านั้น
  const [kind, setKind] = useState<"freq" | "dates">("freq");
  const [picked, setPicked] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const datesMode = kind === "dates" && mode === "continuous";
  const pickedGuard = useRef<HTMLInputElement>(null);
  useEffect(() => {
    pickedGuard.current?.setCustomValidity(picked.length > 0 ? "" : "เลือกวันที่ต้องทำ PM อย่างน้อย 1 วัน");
  }, [picked, datesMode]);
  const today = todayBangkok();
  const firstPicked = datesMode && picked.length > 0 ? firstLockedRound(picked, new Date(`${today}T00:00:00.000Z`)) : null;
  const [propertyId, setPropertyId] = useState(defaultPropertyId ?? "");
  const [assetIds, setAssetIds] = useState<string[]>(
    defaultAssetId ? [defaultAssetId] : []
  );

  const rounds = roundOptions[frequency] ?? [];
  const repeat = pmRepeatLabel(due, frequency, mode);
  const dueDate = due ? new Date(`${due}T00:00:00.000Z`) : null;
  const opens = dueDate ? roundOpensOn(dueDate, leadDays) : null;
  const opensNow = !!opens && ymd(opens) <= todayBangkok();
  // กติกา 10/11/2569: ใบขึ้นในวันของรอบ มีเวลาทำ leadDays วัน
  const finishBy = dueDate ? roundDueAt(dueDate, leadDays) : null;
  const assetOptions: PickOption[] = assets.map((a) => ({
    id: a.id,
    label: a.name,
    sub: a.propertyName,
  }));

  return (
    <Card className="p-5">
      <form action={action} className="flex flex-col gap-4">
        <PmRulesNote points={missedPoints} leadDays={leadDays} />
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">ชื่องาน PM *</span>
          <input
            name="title"
            required
            maxLength={200}
            placeholder="เช่น ล้างแอร์ประจำปี"
            className={inputClass}
          />
        </label>

        {/* อุปกรณ์หลายชิ้น — เลือกแล้วบ้านยึดตามอุปกรณ์ */}
        <MultiPicker
          name="assetIds"
          title="เลือกอุปกรณ์"
          heading="อุปกรณ์ (เลือกได้หลายชิ้น)"
          hint="เลือกอุปกรณ์ที่ต้องทำ PM แบบเดียวกัน — ระบบจะสร้าง 1 แผนต่อ 1 อุปกรณ์"
          emptyText="ไม่เลือก (ผูกกับบ้านอย่างเดียว)"
          addLabel="เลือกอุปกรณ์"
          options={assetOptions}
          defaultSelected={assetIds}
          onChange={setAssetIds}
        />

        {assetIds.length === 0 && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">บ้าน *</span>
            <select
              name="propertyId"
              required
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              className={inputClass}
            >
              <option value="">— เลือกบ้าน —</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {assetIds.length > 0 && (
          <input type="hidden" name="propertyId" value={assets[0]?.propertyId ?? ""} />
        )}

        {/* ─── ประเภท PM ─── */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-(--ink)">ประเภท PM *</span>
          {(
            [
              ["continuous", "ทำต่อเนื่อง", "ทำซ้ำตามความถี่ไปเรื่อย ๆ"],
              ["yearlyRounds", "ทำเป็นรอบต่อปี", "ทำ N รอบ/ปีแล้วเว้นยาว"],
              ["limitedCount", "จำกัดจำนวนครั้ง", "ทำครบ N ครั้งแล้วจบ"],
            ] as const
          ).map(([v, label, hint]) => (
            <label
              key={v}
              className="flex items-start gap-2 rounded-(--radius) border p-2.5"
              style={{
                borderColor: mode === v ? "#0D9488" : "var(--line)",
                backgroundColor: mode === v ? "#F0FDFA" : "transparent",
              }}
            >
              <input
                type="radio"
                name="mode"
                value={v}
                checked={mode === v}
                onChange={() => setMode(v)}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <span className="block text-sm font-medium text-(--ink)">
                  {label}
                </span>
                <span className="block text-xs text-(--ink-soft)">{hint}</span>
              </span>
            </label>
          ))}
        </div>

        {mode === "continuous" && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">ทำเมื่อไหร่ *</span>
            <div className="inline-flex w-full rounded-(--radius) border border-(--line) bg-(--bg-soft) p-1 sm:w-fit" role="group">
              {(
                [
                  ["freq", "ตามความถี่"],
                  ["dates", "เลือกวันเองจากปฏิทิน"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setKind(v)}
                  aria-pressed={kind === v}
                  className={`flex-1 rounded-(--radius) px-3 py-1.5 text-sm sm:flex-none ${kind === v ? "bg-(--brand-navy) font-semibold text-white" : "text-(--ink-soft) hover:text-(--ink)"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {datesMode && (
          <>
            <input type="hidden" name="scheduleKind" value="dates" />
            <input type="hidden" name="fixedDates" value={JSON.stringify(picked)} />
            <PmDatePicker value={picked} onChange={setPicked} today={today} />
            {/* กดสร้างโดยยังไม่เลือกวัน = เบราว์เซอร์เตือนก่อนส่ง · ข้อความตั้ง/ล้างตามจำนวนวันที่เลือกโดยตรง
                (เดิมล้างเฉพาะตอนมี input event ซึ่งไม่เกิดเมื่อค่ามาจาก state → เลือกวันแล้วยังกดสร้างไม่ได้) */}
            <input
              ref={pickedGuard}
              tabIndex={-1}
              aria-hidden="true"
              required
              // ห้ามใส่ readOnly — ช่องอ่านอย่างเดียวถูกข้ามการตรวจ required (เบราว์เซอร์จะไม่เตือน)
              onChange={() => undefined}
              value={picked.length > 0 ? "ok" : ""}
              className="sr-only"
            />
            {firstPicked && (
              <span className="text-xs text-(--ink-soft)" data-testid="pm-due-hint">
                รอบแรก {fmtThaiDate(firstPicked)} · ถัดไป {picked.map(mdShort).join(" · ")} ทุกปี · ใบงานขึ้นในวันนั้น
              </span>
            )}
          </>
        )}

        {mode !== "limitedCount" && !datesMode && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">ความถี่ *</span>
            <select
              name="frequency"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className={inputClass}
            >
              {frequencies.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {mode === "yearlyRounds" && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">
              จำนวนรอบต่อปี
              {rounds.length > 0 ? ` (สูงสุด ${rounds[rounds.length - 1]})` : ""}
            </span>
            {rounds.length > 0 ? (
              <select
                name="roundsPerYear"
                key={frequency}
                defaultValue={String(rounds.includes(2) ? 2 : rounds[0])}
                className={inputClass}
              >
                {rounds.map((n) => (
                  <option key={n} value={n}>
                    {n} รอบ/ปี
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-[#DC2626]">
                ความถี่นี้กำหนดรอบต่อปีไม่ได้ — ระบบจะบันทึกเป็นแบบทำต่อเนื่อง
              </span>
            )}
          </label>
        )}

        <label className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) p-3">
          <input
            type="checkbox"
            name="noExpense"
            value="1"
            className="mt-0.5 h-4 w-4"
          />
          <span>
            <span className="block text-sm font-medium text-(--ink)">
              แผนนี้ไม่มีค่าใช้จ่าย
            </span>
            <span className="block text-xs text-(--ink-soft)">
              เช่น ล้างแอร์ตามรอบที่จ้างเหมารายปีไว้แล้ว — ใบงานที่ระบบสร้างตามรอบ
              จะไม่ถามค่าใช้จ่ายตอนปิดงาน
            </span>
          </span>
        </label>

        {mode === "limitedCount" && (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">
              จำนวนครั้งทั้งหมด *
            </span>
            <input
              name="totalRounds"
              type="number"
              min={2}
              max={24}
              defaultValue={6}
              className={inputClass}
            />
            <span className="text-xs text-(--ink-soft)">
              ทำครบแล้วปิดสัญญา — แต่ละครั้งนัดวันเองหลังจบงานก่อนหน้า
            </span>
          </label>
        )}

        {!datesMode && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">
            วันกำหนดรอบแรก *
          </span>
          <FormDateField name="nextDueDate" required minDate={todayBangkok()} value={due} onChange={setDue} label="วันกำหนดรอบแรก" />
          {dueDate && (
            <span className="text-xs text-(--ink-soft)" data-testid="pm-due-hint">
              รอบแรก {fmtThaiDate(dueDate)}
              {repeat ? ` · ${repeat}` : ""}
              {mode === "limitedCount"
                ? ""
                : `${opensNow ? " · ใบงานขึ้นทันทีหลังกดสร้าง" : ` · ใบงานขึ้นวันที่ ${fmtThaiDate(opens)}`} · ทำให้เสร็จภายใน ${fmtThaiDate(finishBy)}`}
            </span>
          )}
        </div>
        )}

        <div className="flex flex-col gap-1" data-testid="pm-team">
          <AssigneeAndCc users={users} withMemberDue={false} withChecklist />
          <span className="text-[11px] text-(--ink-soft)">แผนแบบกลุ่ม: ใบทุกรอบเปิดให้ทุกคนในทีม · เช็กลิสต์คัดลอกไปทุกใบรอบ</span>
        </div>

        <MultiPicker
          name="ccUserIds"
          title="เพิ่ม CC (แจ้งสำเนา)"
          heading="CC (แจ้งสำเนา)"
          hint="เลือกผู้รับสำเนาการแจ้งเตือน (LINE + in-app)"
          emptyText="ไม่มี (ไม่บังคับ)"
          addLabel="เพิ่ม CC"
          options={users}
          chipBg="#FFF7ED"
          icon="user"
        />

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-(--ink)">รายละเอียด</span>
          <textarea
            name="description"
            rows={2}
            className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
          />
        </label>

        <SubmitButton className="w-full sm:w-40">สร้าง PM</SubmitButton>
      </form>
    </Card>
  );
}

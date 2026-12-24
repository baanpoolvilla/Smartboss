"use client";

import { PickedThumbs, usePickedPhotos } from "@/modules/maintenance/components/picked-photos";
import { SubmitButton } from "./submit-button";

import { useState } from "react";
import {
  ReceiptText,
  ClipboardCheck,
  Plus,
  Trash2,
  Camera,
  Images,
  Send,
  AlertTriangle,
  ClipboardList,
} from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { Input } from "@smartboss/ui/components/input";
import type { PickOption } from "./multi-picker";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useTranslations } from "next-intl";
const inputClass =
  "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--brand-green) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/30";

/** ใบงานต้นทาง เมื่อเปิด PR/PO มาจากหน้าใบงาน */
export interface LinkedWorkOrder {
  id: string;
  code: string;
  title: string;
  propertyName: string;
}

/**
 * ฟอร์มเปิด PR / PO — port ตรงจาก purchase_order_form_screen.dart
 * role สูง (อนุมัติ PO ได้) จะเห็นสวิตช์ "เปิด PR" / "เปิด PO เลย"
 *
 * workOrder != null = เปิดมาจากใบงาน ⇒ ล็อกบ้านตามใบงานนั้น ไม่ให้เลือกใหม่
 * (PR ที่ผูกใบงาน BS-M4 แต่ระบุบ้าน PT-BT2 คือข้อมูลที่ขัดกันเอง แล้วรายงาน
 *  ต้นทุนรายบ้านจะเชื่อไม่ได้)
 */
export function PoForm({
  action,
  properties,
  users,
  canOpenPo,
  workOrder,
  fromTasks = false,
}: {
  action: (formData: FormData) => void | Promise<void>;
  properties: PickOption[];
  users: PickOption[];
  canOpenPo: boolean;
  workOrder?: LinkedWorkOrder | null;
  /** มาจากบอร์ดงาน → บันทึกแล้วกลับใบงานพร้อม ?from=tasks (ปุ่มย้อนกลับของใบงานยังพากลับบอร์ดได้) */
  fromTasks?: boolean;
}) {
  const tx = useTranslations("maint");
  const ceo = useCeoTitle();
  const [openAsPo, setOpenAsPo] = useState(canOpenPo);
  const [isEmergency, setEmergency] = useState(false);
  const [items, setItems] = useState([{ name: "", qty: "1", price: "" }]);
  const picked = usePickedPhotos();

  const total = items.reduce(
    (s, i) => s + (Number(i.qty) || 0) * (Number(i.price) || 0),
    0
  );

  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold text-(--ink)">
        {openAsPo ? tx.raw("m612") : tx.raw("m613")}
      </h1>

      <Card className="p-5">
        <PasteDropFiles label={tx.raw("m2")}>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="openAsPo" value={openAsPo ? "1" : "0"} />
          <input type="hidden" name="isEmergency" value={isEmergency ? "1" : "0"} />
          {workOrder && (
            <input type="hidden" name="workOrderId" value={workOrder.id} />
          )}
          {fromTasks && <input type="hidden" name="from" value="tasks" />}

          {workOrder && (
            <div
              className="flex items-start gap-2 rounded-[12px] border p-3 text-sm"
              style={{ backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }}
            >
              <ClipboardList
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: "#0F766E" }}
              />
              <div className="min-w-0">
                <p className="font-bold" style={{ color: "#0F766E" }}>{tx.raw("m614")}{workOrder.code}
                </p>
                <p className="truncate text-(--ink)">{workOrder.title}</p>
                <p className="text-xs text-(--ink-soft)">
                  {workOrder.propertyName
                    ? tx("m615", { p0: String(workOrder.propertyName) })
                    : ""}{tx.raw("m616")}</p>
              </div>
            </div>
          )}

          {/* ─── สลับ PR / PO (เฉพาะ role สูง) ─── */}
          {canOpenPo && (
            <div>
              <div className="inline-flex overflow-hidden rounded-(--radius) border border-(--line)">
                <button
                  type="button"
                  onClick={() => setOpenAsPo(false)}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm"
                  style={
                    !openAsPo
                      ? { backgroundColor: "#CCFBF1", color: "#0F766E", fontWeight: 700 }
                      : { color: "var(--ink-soft)" }
                  }
                >
                  <ReceiptText className="h-4 w-4" />{tx.raw("m617")}</button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenAsPo(true);
                    setEmergency(false);
                  }}
                  className="flex items-center gap-1.5 border-l border-(--line) px-4 py-2 text-sm"
                  style={
                    openAsPo
                      ? { backgroundColor: "#CCFBF1", color: "#0F766E", fontWeight: 700 }
                      : { color: "var(--ink-soft)" }
                  }
                >
                  <ClipboardCheck className="h-4 w-4" />{tx.raw("m618")}</button>
              </div>
              <p className="mt-1.5 text-xs text-(--ink-soft)">
                {openAsPo
                  ? tx.raw("m619")
                  : tx("m620", { p0: String(ceo) })}
              </p>
            </div>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">
              {openAsPo ? tx.raw("m621") : tx.raw("m622")}
            </span>
            <Input
              name="title"
              required
              maxLength={200}
              /* ตัดที่ 200 ให้ตรงกับ zod max(200) ฝั่ง action — ถ้าเกิน action จะ
                 return เงียบ ๆ ไม่มีอะไรขึ้นบนจอ ซึ่งหาสาเหตุยากมาก */
              defaultValue={
                workOrder
                  ? `อุปกรณ์สำหรับ: ${workOrder.title}`.slice(0, 200)
                  : ""
              }
              placeholder={tx.raw("m623")}
            />
          </label>

          {openAsPo && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m624")}</span>
              <select name="poAssignedTo" defaultValue="" className={inputClass}>
                <option value="">{tx.raw("m586")}</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.sub ? `${u.label} (${u.sub})` : u.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {!workOrder && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-(--ink)">{tx.raw("m625")}</span>
              <select name="propertyId" defaultValue="" className={inputClass}>
                <option value="">{tx.raw("m573")}</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m5")}</span>
            <textarea
              name="description"
              rows={2}
              placeholder={tx.raw("m626")}
              className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
            />
          </label>

          {/* ─── รายการอุปกรณ์ ─── */}
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-(--ink)">{tx.raw("m627")}</h2>
              <button
                type="button"
                onClick={() => setItems([...items, { name: "", qty: "1", price: "" }])}
                className="inline-flex items-center gap-1 text-sm text-[#0F766E]"
              >
                <Plus className="h-4 w-4" />{tx.raw("m219")}</button>
            </div>
            <p className="mt-1 text-xs text-(--ink-soft)">
              {isEmergency
                ? tx.raw("m628")
                : openAsPo
                  ? tx.raw("m629")
                  : tx("m630", { p0: String(ceo) })}
            </p>

            <div className="mt-2 flex flex-col gap-2">
              {items.map((item, i) => (
                <div key={i} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                  <input
                    name="itemName"
                    value={item.name}
                    onChange={(e) =>
                      setItems(
                        items.map((it, j) =>
                          j === i ? { ...it, name: e.target.value } : it
                        )
                      )
                    }
                    placeholder={tx("m631", { p0: String(i + 1) })}
                    aria-label={tx("m631", { p0: String(i + 1) })}
                    className={`${inputClass} flex-3 max-sm:basis-full`}
                  />
                  {isEmergency && (
                    <>
                      <input
                        name="itemQty"
                        value={item.qty}
                        inputMode="numeric"
                        onChange={(e) =>
                          setItems(
                            items.map((it, j) =>
                              j === i ? { ...it, qty: e.target.value } : it
                            )
                          )
                        }
                        placeholder={tx.raw("m260")}
                        aria-label={tx.raw("m260")}
                        className={`${inputClass} w-20! flex-none`}
                      />
                      <input
                        name="itemPrice"
                        value={item.price}
                        inputMode="decimal"
                        onChange={(e) =>
                          setItems(
                            items.map((it, j) =>
                              j === i ? { ...it, price: e.target.value } : it
                            )
                          )
                        }
                        placeholder={tx.raw("m532")}
                        aria-label={tx.raw("m532")}
                        className={`${inputClass} w-28! flex-none`}
                      />
                    </>
                  )}
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems(items.filter((_, j) => j !== i))}
                      aria-label={tx.raw("m218")}
                      className="mt-2.5 text-[#DC2626]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {isEmergency && (
              <p className="mt-2 border-t border-(--line) pt-2 text-right text-base font-bold text-[#B91C1C]">{tx.raw("m534")}{total.toFixed(2)}
              </p>
            )}
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-(--ink)">{tx.raw("m538")}</span>
            <textarea
              name="notes"
              rows={2}
              placeholder={tx.raw("m632")}
              className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)"
            />
          </label>

          {/* ─── รูปประกอบ ─── */}
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-(--ink)">
                {isEmergency ? tx.raw("m633") : tx.raw("m634")}
              </span>
              <label
                className="ml-auto cursor-pointer rounded-(--radius) p-1.5 text-(--ink-soft) hover:bg-(--bg-soft)"
                title={tx.raw("m243")}
              >
                <Camera className="h-5 w-5" />
                <input
                  type="file"
                  name="prImages"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={picked.onPick}
                />
              </label>
              <label
                className="cursor-pointer rounded-(--radius) p-1.5 text-(--ink-soft) hover:bg-(--bg-soft)"
                title={tx.raw("m564")}
              >
                <Images className="h-5 w-5" />
                <input
                  type="file"
                  name="prImages"
                  accept="image/*"
                  multiple
                  className="hidden"
                  ref={picked.inputRef}
                onChange={picked.onPick}
                />
              </label>
            </div>
            <PickedThumbs photos={picked.photos} onRemove={picked.remove} />
            {picked.count === 0 && (
              <p className="mt-1 text-xs text-(--ink-soft)">
                {isEmergency
                  ? tx.raw("m635")
                  : tx.raw("m636")}
              </p>
            )}
          </div>

          {/* ─── กรณีฉุกเฉิน (ซ่อนเมื่อเปิด PO เลย) ─── */}
          {!openAsPo && (
            <div
              className="rounded-[12px] border p-3"
              style={
                isEmergency
                  ? { backgroundColor: "#FEF2F2", borderColor: "#FCA5A5" }
                  : { backgroundColor: "var(--bg-soft)", borderColor: "var(--line)" }
              }
            >
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={isEmergency}
                  onChange={(e) => setEmergency(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <span
                    className="block text-sm font-bold"
                    style={isEmergency ? { color: "#B91C1C" } : undefined}
                  >{tx.raw("m637")}</span>
                  <span
                    className="block text-xs"
                    style={{ color: isEmergency ? "#DC2626" : "var(--ink-soft)" }}
                  >{tx.raw("m638")}{ceo}{tx.raw("m639")}</span>
                </span>
              </label>
              {isEmergency && (
                <textarea
                  name="emergencyReason"
                  required
                  rows={2}
                  placeholder={tx.raw("m640")}
                  aria-label={tx.raw("m641")}
                  className="mt-3 w-full rounded-[8px] border border-(--line) bg-white px-3 py-2 text-sm text-(--ink)"
                />
              )}
            </div>
          )}

          <SubmitButton
            raw
            className="flex h-11 w-full items-center justify-center gap-2 rounded-(--radius) text-sm font-medium text-white hover:brightness-95 disabled:opacity-60"
            style={{
              backgroundColor:
                isEmergency && !openAsPo ? "#B91C1C" : "var(--brand-green)",
            }}
          >
            {openAsPo ? (
              <>
                <ClipboardCheck className="h-4 w-4" />{tx.raw("m642")}</>
            ) : isEmergency ? (
              <>
                <AlertTriangle className="h-4 w-4" />{tx.raw("m643")}{ceo}{tx.raw("m366")}</>
            ) : (
              <>
                <Send className="h-4 w-4" />{tx.raw("m644")}{ceo}{tx.raw("m366")}</>
            )}
          </SubmitButton>
        </form>
        </PasteDropFiles>
      </Card>
    </>
  );
}

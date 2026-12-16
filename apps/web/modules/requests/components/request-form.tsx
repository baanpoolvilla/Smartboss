"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { createOtGroupAction, createRequestAction, previewRequestAction, updateRequestAction, type Preview, type UploadedFile } from "../actions";
import {
  KIND_META,
  amountMismatch,
  baht,
  borneBreakdown,
  contractorBreakdown,
  hoursText,
  minutesBetween,
  parseMoney,
  round2,
  thaiDate,
  type RequestKind,
  type RequestSettings,
  activeOtRates,
  PETTY_CATEGORIES,
  WORKER_OT_PRESETS,
  multText,
  parseWorkerOtPercent,
} from "../lib/types";
import { NO_RECEIPT_REASONS } from "../lib/spend-rules";
import { NameHints, type TypedName } from "./name-hints";
import { FilePicker } from "./file-picker";
import { PersonPicker, type PickItem } from "./person-picker";
import { KindChip, MoneyRow, Notice } from "./ui";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { ceoText } from "@/lib/ceo-title-shared";
export interface FormPerson {
  userId: string;
  name: string;
  email: string | null;
  roleLabel: string | null;
  isWorker: boolean;
  departmentName: string | null;
}
export interface FormVendor {
  id: string;
  name: string;
  whtPercent: number;
  vatRegistered: boolean;
}

const field = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink) focus-visible:border-(--app) focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--app)/25";
const fieldNoW = field.replace("w-full ", "");
const labelCls = "flex flex-col gap-1.5 text-sm";
const labelText = "font-semibold text-(--ink)";

/** ค่าเดิมของใบที่กำลังแก้ (หน้า /requests/[id]/edit) */
export interface EditInitial {
  beneficiaryUserId: string;
  onBehalf: boolean;
  workDate: string;
  otStart: string;
  otEnd: string;
  rateId: string;
  /** OT คนงาน: อัตราที่เลือกไว้ในใบ (% · null = ตามที่ตั้งไว้ของคนงาน) */
  workerOtPercent?: number | null;
  amount: string;
  /** OT คนงาน: ค่า OT ที่คนลงพิมพ์ไว้เอง */
  otAmount?: string;
  title: string;
  detail: string;
  lines: { item: string; amount: string; propertyId?: string }[];
  propertyId: string;
  workOrderId: string;
  vendorId: string;
  vendorName: string;
  vatOn: boolean;
  whtPercent: number;
  /** จ่ายร้านไปเต็มแล้ว บริษัทออกภาษีให้ */
  whtBorne?: boolean;
  /** คนที่ยังไม่มีในระบบ (พิมพ์ชื่อไว้ก่อน) */
  pendingName?: string;
  pendingKind?: "worker" | "staff";
  files: UploadedFile[];
  /** หมวดค่าใช้จ่าย (เบิกค่าใช้จ่าย/เบิกไปซื้อของ) */
  category?: string;
  /** ร้านไม่มีบิล (ใบรับรองแทนใบเสร็จ) */
  noReceipt?: { seller: string; sellerAddress: string; reason: string } | null;
}

export function RequestForm({
  editId,
  initial,
  kinds,
  initialKind,
  workerOtPercent = 150,
  me,
  canFileOthers,
  canManageVendors = false,
  people,
  properties,
  workOrders,
  vendors,
  settings,
  today,
  advanceRound,
  typedNames = [],
  workerOnly = false,
  canSetWorkerRate = false,
}: {
  /** ชื่อที่เคยพิมพ์ไว้ (ยังไม่มีในระบบ) — เสนอให้เลือกตอนพิมพ์ชื่อใหม่ */
  typedNames?: TypedName[];
  /** เปิดจากแท็บ OT คนงาน — เลือก/พิมพ์ชื่อได้เฉพาะคนงาน ส่งแล้วกลับแท็บนั้น */
  workerOnly?: boolean;
  /** กล่องค่าแรง/อัตรา OT คนงาน — เฉพาะคนที่อนุมัติ · คนลงเห็นแค่ ชื่อ วัน เวลา ทำอะไร (ผู้ใช้ 16/12/2569) */
  canSetWorkerRate?: boolean;
  kinds: RequestKind[];
  initialKind: RequestKind | null;
  me: { userId: string; name: string };
  canFileOthers: boolean;
  /** เห็นลิงก์ "+ เพิ่มเข้าทะเบียน" — เฉพาะคนที่เข้าหน้าทะเบียนช่างได้ (VENDOR_PERMS) */
  canManageVendors?: boolean;
  people: FormPerson[];
  properties: { id: string; name: string }[];
  workOrders: { id: string; code: string; title: string; propertyId: string }[];
  vendors: FormVendor[];
  settings: RequestSettings;
  today: string;
  /** เบิกล่วงหน้าวันนี้จะหักคืนเงินเดือนรอบไหน (เฉพาะบริษัทที่ใช้โมดูลเงินเดือน) */
  advanceRound?: string | null;
  /** มี = แก้ใบเดิม (เปลี่ยนประเภทไม่ได้) */
  editId?: string;
  /** % OT คนงานของบริษัท — คิดยอดประมาณให้ชื่อที่ยังไม่มีในระบบ */
  workerOtPercent?: number;
  initial?: EditInitial;
}) {
  const ceo = useCeoTitle();
  const router = useRouter();
  const [kind, setKind] = useState<RequestKind | null>(initialKind && kinds.includes(initialKind) ? initialKind : kinds.length === 1 ? kinds[0]! : null);
  const [beneficiary, setBeneficiary] = useState<string>(initial?.beneficiaryUserId ?? "");
  const [onBehalf, setOnBehalf] = useState(initial?.onBehalf ?? false);
  const [workDate, setWorkDate] = useState(initial?.workDate ?? today);
  const [otStart, setOtStart] = useState(initial?.otStart || "17:00");
  const [otEnd, setOtEnd] = useState(initial?.otEnd || "19:00");
  const otRates = activeOtRates(settings);
  const [rateId, setRateId] = useState(initial?.rateId || (otRates[0]?.id ?? ""));
  // OT คนงาน: อัตรา ×1.5 / ×2 / ... เลือกต่อใบ (null = ตามที่ตั้งไว้ของคนงาน) — 2/12/2569
  const [workerPct, setWorkerPct] = useState<number | null>(initial?.workerOtPercent ?? null);
  // ค่า OT ที่คนลงพิมพ์เอง — null = ปิดอยู่ (ให้ HR ใส่) · ผู้ใช้ 16/12/2569 "ถ้ารู้ก็ใส่ ไม่รู้ก็ซ่อนไว้รอ HR"
  const [otMoney, setOtMoney] = useState<string | null>(initial?.otAmount || null);
  const [customMult, setCustomMult] = useState<string>(initial?.workerOtPercent && !(WORKER_OT_PRESETS as readonly number[]).includes(initial.workerOtPercent) ? String(initial.workerOtPercent / 100) : "");
  const [amount, setAmount] = useState(initial?.amount ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [detail, setDetail] = useState(initial?.detail ?? "");
  const [lines, setLines] = useState<{ item: string; amount: string; propertyId?: string }[]>(initial?.lines.length ? initial.lines : [{ item: "", amount: "" }]);
  const [category, setCategory] = useState(initial?.category ?? "");
  // ซื้อของให้หลายบ้านในใบเดียว — เลือกบ้านต่อรายการ (ผู้ใช้ 22/11/2569)
  const [multiHouse, setMultiHouse] = useState(Boolean(initial?.lines.some((l) => l.propertyId)));
  // ร้านไม่มีบิล — ใบรับรองแทนใบเสร็จ (บริษัทเปิดในตั้งค่า)
  const [noBill, setNoBill] = useState(Boolean(initial?.noReceipt));
  const [nrSeller, setNrSeller] = useState(initial?.noReceipt?.seller ?? "");
  const [nrAddress, setNrAddress] = useState(initial?.noReceipt?.sellerAddress ?? "");
  const [nrReason, setNrReason] = useState(initial?.noReceipt?.reason ?? NO_RECEIPT_REASONS[0]);
  // ใบเสร็จที่อ่านยอดได้แล้ว นับต่อยอดเงิน — แยกแถวที่พิมพ์เองไว้ก่อนแนบ ออกจากแถวที่ใบเสร็จใบใหม่ต้องเพิ่ม
  const receiptAmountsRead = useRef(new Map<number, number>());
  const [propertyId, setPropertyId] = useState(initial?.propertyId ?? "");
  const [workOrderId, setWorkOrderId] = useState(initial?.workOrderId ?? "");
  const [vendorId, setVendorId] = useState(initial?.vendorId ?? "");
  const [vendorName, setVendorName] = useState(initial?.vendorName ?? "");
  const [vatOn, setVatOn] = useState(initial?.vatOn ?? false);
  const [whtPercent, setWhtPercent] = useState(initial?.whtPercent ?? 3);
  // จ่ายร้านไปเต็มแล้ว (ไม่ได้หัก) — บริษัทออกภาษีให้ · มีเฉพาะบริษัทที่เปิดในตั้งค่า
  const [whtBorneTick, setWhtBorne] = useState(initial?.whtBorne ?? false);
  const whtBorne = kind === "contractor" && settings.whtBorneAllowed && whtPercent > 0 && whtBorneTick;
  const [files, setFiles] = useState<UploadedFile[]>(initial?.files ?? []);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  // OT: คนอื่นที่ทำงานเดียวกัน (ผู้ใช้ 6/11/2569) — ส่งแล้วแยกเป็นใบละคน · ใบที่กำลังแก้ไม่มีช่องนี้
  const [extras, setExtras] = useState<string[]>([]);
  const [extraPreviews, setExtraPreviews] = useState<Record<string, Preview>>({});
  // คนงานที่ยังไม่มีในระบบ — พิมพ์ชื่อไว้ก่อน ผูกกับคนงานจริงทีหลังในใบ (ผู้ใช้ 6/11/2569)
  const [pendingNames, setPendingNames] = useState<string[]>([]);
  // ชื่อที่พิมพ์ไว้ที่เป็นพนักงานรายเดือน (ไม่อยู่ในนี้ = คนงานรายวัน แบบเดิม) — ผู้ใช้ 2/12/2569 "พิมชื่อดีกว่าให้ลองรับก่อน"
  const [pendingStaff, setPendingStaff] = useState<string[]>([]);
  const [typingKind, setTypingKind] = useState<"worker" | "staff">("worker");
  const [typing, setTyping] = useState<string | null>(null);
  const [pendingWages, setPendingWages] = useState<Record<string, string>>({});

  const selfKind = kind === "expense" || kind === "cash_advance";
  // คนที่ยังไม่มีในระบบ: พิมพ์ชื่อไว้ก่อน ผูกทีหลัง (ทาง ข 22/11/2569 · บริษัทเปิดในตั้งค่า)
  const [pendingName, setPendingName] = useState<string | null>(initial?.pendingName ?? null);
  const [pendingKind, setPendingKind] = useState<"worker" | "staff">(initial?.pendingKind ?? "staff");
  const canPend = settings.unlinkedAllowed && canFileOthers && (kind === "expense" || kind === "cash_advance" || kind === "advance");
  const pendingActive = canPend && pendingName !== null && (kind === "advance" || onBehalf);
  const pendingTyped = pendingActive ? (pendingName ?? "").trim() : "";
  const effectiveBeneficiary = kind === "contractor" || pendingActive ? null : selfKind && !onBehalf ? me.userId : beneficiary || null;
  const person = people.find((p) => p.userId === effectiveBeneficiary) ?? null;
  const vendor = vendors.find((v) => v.id === vendorId) ?? null;

  // เปลี่ยนประเภท = ล้างค่าที่ไม่เกี่ยว (กันส่งตัวเลขของประเภทเดิมไป)
  function pickKind(k: RequestKind) {
    setKind(k);
    setError(null);
    setFiles([]);
    setAmount("");
    setTitle("");
    setLines([{ item: "", amount: "" }]);
    setPreview(null);
    setOnBehalf(false);
    setBeneficiary("");
    setWorkDate(today);
    setExtras([]);
    setExtraPreviews({});
    setPendingNames([]);
    setTyping(null);
    setCategory("");
    setMultiHouse(false);
    setNoBill(false);
    setPendingName(null);
  }

  const linesTotal = useMemo(() => round2(lines.reduce((s, l) => s + (Number.isFinite(parseMoney(l.amount)) ? parseMoney(l.amount) : 0), 0)), [lines]);
  const usesLines = kind === "expense";
  const numericAmount = usesLines ? linesTotal : parseMoney(amount);
  // ช่างภายนอก: เกณฑ์ "ยอดเกิน … ต้องผ่าน CEO" เทียบยอดตามบิลร้าน (ค่าจ้าง + VAT ก่อนหัก ณ ที่จ่าย) เหมือนตอนบันทึกใบ
  // (ผู้ใช้ 30/10/2569 "ตามยอดจริงก่อนหักลบ" · เดิมฟอร์มเทียบค่าจ้างก่อน VAT ไม่ตรงกับตอนอนุมัติ)
  const routeAmount = kind === "contractor" && Number.isFinite(numericAmount) ? contractorBreakdown(numericAmount, vatOn ? settings.vatPercent : 0, whtPercent).gross : numericAmount;

  // ตัวเลข/ข้อเตือนจากเซิร์ฟเวอร์ (เงินเดือน ค่าแรง เพดาน ผู้อนุมัติ ลงซ้ำ) — หน่วงสั้น ๆ ไม่ยิงทุกตัวอักษร
  const seq = useRef(0);
  useEffect(() => {
    if (!kind) return;
    if (kind !== "contractor" && !effectiveBeneficiary && !pendingTyped) {
      setPreview(null);
      return;
    }
    const n = ++seq.current;
    setChecking(true);
    const t = setTimeout(async () => {
      const res = await previewRequestAction({
        kind,
        beneficiaryUserId: effectiveBeneficiary,
        workDate,
        otStart,
        otEnd,
        otRateId: rateId,
        workerOtPercent: workerPct,
        amount: Number.isFinite(routeAmount) ? routeAmount : 0,
        exceptRequestId: editId,
        category: category || null,
        whtBorne,
        ...(pendingTyped ? { pendingName: pendingTyped, pendingKind } : {}),
      });
      if (n !== seq.current) return;
      setChecking(false);
      if (res.ok) setPreview(res.preview);
    }, 350);
    return () => clearTimeout(t);
  }, [kind, effectiveBeneficiary, workDate, otStart, otEnd, rateId, workerPct, routeAmount, editId, category, whtBorne, pendingTyped, pendingKind]);

  // คนที่ทำด้วยกัน: ตรวจ + คิดเงินทีละคน (กติกาเดียวกับคนแรก)
  const groupMode = kind === "ot" && !editId;
  const extraIds = groupMode ? extras.filter((id) => id !== effectiveBeneficiary) : [];
  const extraKey = extraIds.join(",");
  const seqExtra = useRef(0);
  useEffect(() => {
    if (!groupMode || extraIds.length === 0) {
      setExtraPreviews({});
      return;
    }
    const n = ++seqExtra.current;
    const t = setTimeout(async () => {
      const results = await Promise.all(
        extraIds.map((id) => previewRequestAction({ kind: "ot", beneficiaryUserId: id, workDate, otStart, otEnd, otRateId: rateId, workerOtPercent: workerPct, amount: 0 })),
      );
      if (n !== seqExtra.current) return;
      const next: Record<string, Preview> = {};
      results.forEach((r, i) => {
        if (r.ok) next[extraIds[i]!] = r.preview;
      });
      setExtraPreviews(next);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupMode, extraKey, workDate, otStart, otEnd, rateId, workerPct]);

  const vendorInit = useRef(Boolean(editId));
  useEffect(() => {
    if (vendorInit.current) {
      vendorInit.current = false;
      return;
    }
    if (vendor) {
      setVatOn(vendor.vatRegistered);
      setWhtPercent(vendor.whtPercent);
    }
  }, [vendor]);

  const wos = workOrders.filter((w) => !propertyId || w.propertyId === propertyId);
  const receipts = files.filter((f) => f.role === "receipt");
  const mismatch = usesLines && receipts.length > 0 ? amountMismatch(receipts, linesTotal) : null;
  const breakdown = kind === "contractor" && Number.isFinite(parseMoney(amount)) ? contractorBreakdown(parseMoney(amount), vatOn ? settings.vatPercent : 0, whtPercent) : null;
  const borne = whtBorne && Number.isFinite(parseMoney(amount)) ? borneBreakdown(parseMoney(amount), vatOn ? settings.vatPercent : 0, whtPercent) : null;
  const otMinutes = /^\d{2}:\d{2}$/.test(otStart) && /^\d{2}:\d{2}$/.test(otEnd) ? minutesBetween(otStart, otEnd) : 0;
  const manualOt = kind === "ot" && preview?.baseKind === "manual";
  // ไม่มีเงินเดือนในระบบ = ยื่นแบบไม่มียอด HR ใส่ตอนตรวจ (ผู้ใช้ 8/11/2569)
  const otAmount = kind === "ot" ? (manualOt ? null : (preview?.amount ?? null)) : null;
  const nameOfPerson = (id: string) => people.find((p) => p.userId === id)?.name ?? "";
  const extraBlocks = extraIds.flatMap((id) => {
    const p = extraPreviews[id];
    if (!p) return [];
    const own = p.blocks.map((b) => `${nameOfPerson(id)}: ${b}`);
    return own;
  });
  const pendingList = groupMode ? pendingNames : [];
  const addPending = (raw: string) => {
    const n = raw.trim();
    if (n && !pendingNames.includes(n)) {
      setPendingNames([...pendingNames, n]);
      setPendingStaff(typingKind === "staff" ? [...pendingStaff.filter((x) => x !== n), n] : pendingStaff.filter((x) => x !== n));
    }
    setTyping(null);
  };
  // ใบ OT นี้มีคนงาน/พนักงานในระบบไหม — โชว์กล่องคิดเงินของแต่ละแบบ
  const pickedPeople = [person, ...extraIds.map((id) => people.find((p) => p.userId === id) ?? null)].filter((p): p is FormPerson => !!p);
  const hasWorker = kind === "ot" && (pickedPeople.some((p) => p.isWorker) || pendingList.some((n) => !pendingStaff.includes(n)));
  const hasSystemWorker = pickedPeople.some((p) => p.isWorker);
  const hasTypedWorker = pendingList.some((n) => !pendingStaff.includes(n));
  const hasSystemStaff = pickedPeople.some((p) => !p.isWorker);
  const hasTypedStaff = pendingList.some((n) => pendingStaff.includes(n));
  const hasStaff = kind === "ot" && (hasSystemStaff || hasTypedStaff);
  // พิมพ์อัตราเองแต่ใช้ไม่ได้ (น้อยกว่า ×1 / เกิน ×5) — ห้ามส่ง ไม่งั้นใบจะกลับไปใช้อัตราปกติเงียบ ๆ
  const badMult = kind === "ot" && hasWorker && customMult !== "" && workerPct === null;
  const realCount = (effectiveBeneficiary ? 1 : 0) + extraIds.length;
  const canTypeOtMoney = hasWorker && !hasStaff && realCount + pendingList.length === 1;
  const typedOtMoney = canTypeOtMoney && otMoney !== null && parseMoney(otMoney) > 0 ? parseMoney(otMoney) : null;
  // ส่งแบบกลุ่มเมื่อมีมากกว่าหนึ่งคน หรือมีชื่อที่รอผูก (ลงคนเดียวปกติใช้ทางเดิม)
  const groupCount = groupMode && (extraIds.length > 0 || pendingList.length > 0) ? realCount + pendingList.length : 0;
  const blocks = [
    ...(groupCount > 0 && preview ? (preview.blocks).map((b) => `${person?.name ?? ""}: ${b}`) : (preview?.blocks ?? [])),
    ...extraBlocks,
  ];
  const extraChecking = extraIds.some((id) => !extraPreviews[id]);
  const fileBlock = files.some((f) => f.duplicateOf);

  const total =
    kind === "contractor" ? (borne ? borne.paid : (breakdown?.net ?? 0)) : kind === "ot" ? (Number.isFinite(otAmount ?? NaN) ? (otAmount as number) : 0) : Number.isFinite(numericAmount) ? numericAmount : 0;

  function submit() {
    if (!kind) return;
    setError(null);
    startSave(async () => {
      const payload = {
        kind,
        beneficiaryUserId: effectiveBeneficiary,
        vendorId: vendorId || null,
        vendorName,
        title,
        detail,
        workDate,
        otStart,
        otEnd,
        otRateId: rateId,
        workerOtPercent: kind === "ot" ? workerPct : null,
        otAmount: canTypeOtMoney && otMoney !== null ? parseMoney(otMoney) || 0 : null,
        amount: kind === "contractor" || kind === "advance" || kind === "cash_advance" ? parseMoney(amount) : usesLines ? linesTotal : undefined,
        lines: usesLines ? lines.map((l) => ({ item: l.item, amount: parseMoney(l.amount), propertyId: multiHouse ? l.propertyId || null : null })) : undefined,
        propertyId: propertyId || null,
        workOrderId: workOrderId || null,
        vatOn,
        whtPercent,
        whtBorne,
        ...(pendingTyped ? { pendingName: pendingTyped, pendingKind } : {}),
        attachments: noBill ? files.filter((f) => f.role !== "receipt") : files,
        category: selfKind ? category || null : null,
        noReceipt:
          kind === "expense" && noBill
            ? { date: workDate, seller: nrSeller, sellerAddress: nrAddress, reason: nrReason, items: lines.map((l) => ({ item: l.item, amount: parseMoney(l.amount) })) }
            : undefined,
      };
      if (groupCount > 0) {
        const wages: Record<string, number> = {};
        for (const n of pendingList) {
          const w = parseMoney(pendingWages[n] ?? "");
          if (Number.isFinite(w) && w > 0) wages[n] = w;
        }
        const kinds: Record<string, "staff"> = Object.fromEntries(pendingList.filter((n) => pendingStaff.includes(n)).map((n) => [n, "staff" as const]));
        const res = await createOtGroupAction(payload, [...(effectiveBeneficiary ? [effectiveBeneficiary] : []), ...extraIds], pendingList, wages, kinds);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        router.push(workerOnly ? `/daily-workers/pay/ot?created=${res.ids.length}` : `/requests?created=${res.ids.length}`);
        return;
      }
      const res = editId ? await updateRequestAction(editId, payload) : await createRequestAction(payload);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (workerOnly && !editId) {
        router.push(`/daily-workers/pay/ot?created=1&id=${res.id}`);
        return;
      }
      router.push(`/requests/${res.id}?${editId ? "edited" : "created"}=1`);
    });
  }

  /* ───────── เลือกประเภท ───────── */
  const picker = (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {kinds.map((k) => {
        const m = KIND_META[k];
        const on = kind === k;
        return (
          <button
            key={k}
            type="button"
            onClick={() => pickKind(k)}
            aria-pressed={on}
            className={`flex flex-col items-start gap-1 rounded-(--radius-lg) border p-3.5 text-left transition-colors ${on ? "border-2 border-(--brand-navy) bg-slate-50 p-[13px]" : "border-(--line) bg-(--bg) hover:bg-(--bg-soft)"}`}
          >
            <span className="flex items-center gap-2">
              <KindChip kind={k} />
              <span className="text-sm font-bold text-(--ink)">{m.label}</span>
            </span>
            <span className="text-xs text-(--ink-soft)">{m.hint}</span>
            <span className="text-[11px] text-(--ink-soft)">
              {m.who} · {ceoText(m.approver, ceo)}
            </span>
          </button>
        );
      })}
    </div>
  );

  if (!kind) {
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-base font-bold text-(--ink)">จะยื่นเรื่องอะไร</h2>
        {picker}
      </div>
    );
  }

  const pendingKinds = (["worker", "staff"] as const).filter((k) => kind !== "advance" || settings.advanceRules.who === "all" || settings.advanceRules.who === k);
  const pendingBox = (
    <div className="flex flex-col gap-2 rounded-(--radius) border border-amber-300 bg-amber-50 p-3">
      <label className={labelCls}>
        <span className={labelText}>ชื่อคนที่ยังไม่มีในระบบ</span>
        <input className={field} value={pendingName ?? ""} onChange={(e) => setPendingName(e.target.value)} placeholder="ชื่อ-นามสกุล หรือชื่อที่เรียก" maxLength={120} autoFocus />
      </label>
      <NameHints
        value={pendingName ?? ""}
        typed={typedNames}
        people={people}
        onPickTyped={(t) => {
          setPendingName(t.name);
          if (t.kind !== "vendor" && pendingKinds.includes(t.kind)) setPendingKind(t.kind);
        }}
        onPickPerson={(id) => {
          setPendingName(null);
          setBeneficiary(id);
        }}
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="เป็นคนงานหรือพนักงาน">
        {pendingKinds.map((k) => (
          <button key={k} type="button" aria-pressed={pendingKind === k} onClick={() => setPendingKind(k)} className={`h-9 rounded-full px-3.5 text-sm ${pendingKind === k ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
            {k === "worker" ? "คนงานรายวัน" : "พนักงานรายเดือน"}
          </button>
        ))}
      </div>
      <span className="text-xs text-(--ink-soft)">อนุมัติและจ่ายได้ตามปกติ · เพิ่มคนนี้เข้าระบบแล้วกดผูกชื่อในใบ{kind === "advance" ? ` · เบิกล่วงหน้าต้องให้ ${ceo} อนุมัติ ยังไม่นับเพดานจนกว่าจะผูก` : ""}</span>
      <button type="button" className="self-start text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setPendingName(null)}>
        เลือกจากรายชื่อแทน
      </button>
    </div>
  );
  const pendingLink =
    canPend && !pendingActive ? (
      <button
        type="button"
        className="-mt-1 self-start text-xs font-medium text-(--app-strong) hover:underline"
        onClick={() => {
          setPendingName("");
          setBeneficiary("");
          setPendingKind(pendingKinds.includes(kind === "advance" ? "worker" : "staff") ? (kind === "advance" ? "worker" : "staff") : pendingKinds[0]!);
        }}
      >
        ＋ ยังไม่มีในระบบ? พิมพ์ชื่อไว้ก่อน
      </button>
    ) : null;

  // รายชื่อสำหรับช่องค้นหา — บรรทัดรองแยกคนชื่อซ้ำ (แผนก · บทบาท · อีเมล)
  const peopleItems = (exclude: string | null): PickItem[] =>
    people
      .filter((p) => p.userId !== exclude)
      .map((p) => ({
        id: p.userId,
        name: p.name,
        badge: p.isWorker ? "คนงาน" : undefined,
        sub: [p.departmentName, p.isWorker ? "คนงานรายวัน" : p.roleLabel, p.email].filter(Boolean).join(" · "),
        keywords: p.email ?? "",
      }));

  const placeFields = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <PersonPicker
        label="บ้าน / สถานที่ (ถ้ามี)"
        placeholder="พิมพ์ชื่อบ้าน"
        emptyText="ไม่พบบ้านนี้"
        allowClear
        items={properties.map((p) => ({ id: p.id, name: p.name, sub: "" }))}
        value={propertyId}
        onChange={(v) => {
          setPropertyId(v);
          setWorkOrderId("");
        }}
      />
      <PersonPicker
        label="ใบงานที่เกี่ยวข้อง (ถ้ามี)"
        placeholder="พิมพ์เลขใบงานหรือชื่องาน"
        emptyText="ไม่พบใบงาน"
        allowClear
        items={wos.map((w) => ({ id: w.id, name: `${w.code} · ${w.title}`, sub: properties.find((p) => p.id === w.propertyId)?.name ?? "" }))}
        value={workOrderId}
        onChange={(v) => {
          setWorkOrderId(v);
          const wo = wos.find((w) => w.id === v);
          if (wo && !propertyId) setPropertyId(wo.propertyId);
        }}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {editId ? (
        <div className="flex items-center gap-2 rounded-(--radius-lg) border border-(--line) bg-(--bg) px-4 py-3">
          <KindChip kind={kind} />
          <span className="text-sm font-bold text-(--ink)">แก้ไข{KIND_META[kind].label}</span>
          <span className="ml-auto text-xs text-(--ink-soft)">แก้ได้จนกว่าจะมีคนอนุมัติ</span>
        </div>
      ) : (
      <details className="group rounded-(--radius-lg) border border-(--line) bg-(--bg)">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3">
          <span className="flex items-center gap-2">
            <KindChip kind={kind} />
            <span className="text-sm font-bold text-(--ink)">{KIND_META[kind].label}</span>
          </span>
          <span className="text-xs font-medium text-(--app-strong)">เปลี่ยนประเภท</span>
        </summary>
        <div className="border-t border-(--line) p-3">{picker}</div>
      </details>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* ───────── ฟอร์ม ───────── */}
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 sm:p-5">
          {/* ใคร */}
          {kind === "contractor" ? (
            <div className="flex flex-col gap-2">
              <PersonPicker
                label="จ้างใคร"
                placeholder="พิมพ์ชื่อช่าง/ร้าน"
                emptyText="ยังไม่มีในทะเบียน — พิมพ์ชื่อในช่องด้านล่าง"
                allowClear
                items={vendors.map((v) => ({ id: v.id, name: v.name, sub: [v.whtPercent ? `หัก ณ ที่จ่าย ${v.whtPercent}%` : "ไม่หัก ณ ที่จ่าย", v.vatRegistered ? "จด VAT" : ""].filter(Boolean).join(" · ") }))}
                value={vendorId}
                onChange={(v) => {
                  setVendorId(v);
                  if (v) setVendorName("");
                }}
              />
              {!vendorId && (
                <input className={field} placeholder="ชื่อช่าง/ร้าน (ยังไม่อยู่ในทะเบียน)" value={vendorName} onChange={(e) => setVendorName(e.target.value)} aria-label="ชื่อช่างหรือร้าน" />
              )}
              {canManageVendors && (
                <Link href="/requests/vendors" className="self-start text-xs font-medium text-(--app-strong) underline-offset-2 hover:underline">
                  + เพิ่มเข้าทะเบียน (เก็บเลขภาษี บัญชีธนาคาร ไว้ใช้ครั้งต่อไป)
                </Link>
              )}
            </div>
          ) : selfKind ? (
            <div className="flex flex-col gap-2">
              {!onBehalf ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm">
                  <span>
                    เบิกให้: <strong>{me.name}</strong> (ตัวเอง)
                  </span>
                  {canFileOthers && (
                    <button type="button" className="text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setOnBehalf(true)}>
                      ยื่นแทนคนอื่น
                    </button>
                  )}
                </div>
              ) : pendingActive ? (
                pendingBox
              ) : (
                <PersonPicker label="ยื่นแทนใคร" items={peopleItems(null)} value={beneficiary} onChange={setBeneficiary} />
              )}
              {onBehalf && pendingLink}
            </div>
          ) : kind === "advance" && pendingActive ? (
            pendingBox
          ) : (
            <PersonPicker
              label={kind === "ot" ? "ใครทำ OT" : "เบิกให้ใคร"}
              items={kind === "advance" && settings.advanceRules.who !== "all" ? peopleItems(me.userId).filter((i) => !!people.find((p) => p.userId === i.id)?.isWorker === (settings.advanceRules.who === "worker")) : peopleItems(me.userId)}
              value={beneficiary}
              onChange={setBeneficiary}
              hint={kind === "ot" ? "ลง OT ให้ตัวเองไม่ได้" : kind === "advance" && settings.advanceRules.who !== "all" ? (settings.advanceRules.who === "worker" ? "เบิกล่วงหน้าได้เฉพาะคนงานรายวัน" : "เบิกล่วงหน้าได้เฉพาะพนักงานรายเดือน") : "ขอให้ตัวเองไม่ได้"}
            />
          )}
          {kind === "advance" && pendingLink}
          {groupMode && (effectiveBeneficiary || pendingList.length > 0 || typing !== null) && (
            <div className="flex flex-col gap-2 rounded-(--radius) border border-dashed border-(--line) p-3">
              {pendingList.length > 0 && (
                <ul className="flex flex-col gap-1.5" aria-label="คนที่ยังไม่มีในระบบ">
                  {pendingList.map((n) => (
                    <li key={n} className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius) bg-amber-50 px-3 py-1.5 text-sm">
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-semibold text-(--ink)">{n}</span>
                        <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{pendingStaff.includes(n) ? "พนักงาน" : "คนงาน"} · ยังไม่มีในระบบ</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`เอา ${n} ออก`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-(--ink-soft) hover:bg-(--bg)"
                        onClick={() => {
                          setPendingNames(pendingNames.filter((x) => x !== n));
                          setPendingStaff(pendingStaff.filter((x) => x !== n));
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {extraIds.length > 0 && (
                <ul className="flex flex-col gap-1.5" aria-label="คนที่ทำด้วยกัน">
                  {extraIds.map((id) => {
                    const p = people.find((x) => x.userId === id);
                    return (
                      <li key={id} className="flex items-center justify-between gap-2 rounded-(--radius) bg-(--bg-soft) px-3 py-1.5 text-sm">
                        <span className="min-w-0 truncate">
                          <span className="font-semibold text-(--ink)">{p?.name ?? id}</span>
                          {p?.isWorker && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">คนงาน</span>}
                        </span>
                        <button
                          type="button"
                          aria-label={`เอา ${p?.name ?? ""} ออก`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-(--ink-soft) hover:bg-(--bg)"
                          onClick={() => setExtras(extras.filter((x) => x !== id))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {effectiveBeneficiary && realCount + pendingList.length < 30 && (
                <PersonPicker
                  label={realCount + pendingList.length > 1 ? `เพิ่มคนที่ทำด้วยกันอีก (รวม ${realCount + pendingList.length} คน)` : "มีคนทำด้วยกันอีกไหม (ถ้ามี)"}
                  placeholder="พิมพ์ชื่อคนที่ทำงานนี้ด้วยกัน"
                  items={peopleItems(me.userId).filter((i) => i.id !== effectiveBeneficiary && !extras.includes(i.id))}
                  value=""
                  onChange={(v) => v && setExtras([...extras, v])}
                  hint="วันที่ เวลา อัตรา และงานเดียวกัน · ส่งแล้วแยกเป็นใบละคน แต่ละคนคิดเงินจากเงินเดือน/ค่าแรงของตัวเอง ไม่หารกัน"
                />
              )}
              {typing !== null && (
                <div className="flex flex-col gap-1.5 text-sm">
                  <label htmlFor="pending-name" className="font-semibold text-(--ink)">ชื่อคนที่ยังไม่มีในระบบ</label>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="เป็นคนงานหรือพนักงาน">
                    {(workerOnly ? (["worker"] as const) : (["worker", "staff"] as const)).map((k) => (
                      <button key={k} type="button" aria-pressed={typingKind === k} onClick={() => setTypingKind(k)} className={`h-9 rounded-full px-3.5 text-sm ${typingKind === k ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
                        {k === "worker" ? "คนงานรายวัน" : "พนักงานรายเดือน"}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      id="pending-name"
                      autoFocus
                      className={`${fieldNoW} min-w-0 flex-1`}
                      placeholder="เช่น มิ้นต์ (คนงานใหม่)"
                      value={typing}
                      maxLength={120}
                      onChange={(e) => setTyping(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addPending(typing);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="h-11 shrink-0 rounded-(--radius) bg-(--app) px-4 text-sm font-semibold text-white disabled:opacity-50"
                      disabled={!typing.trim()}
                      onClick={() => {
                        addPending(typing);
                      }}
                    >
                      เพิ่ม
                    </button>
                    <button type="button" className="h-11 shrink-0 rounded-(--radius) border border-(--line) px-3 text-sm text-(--ink-soft)" onClick={() => setTyping(null)}>
                      ยกเลิก
                    </button>
                  </div>
                  <NameHints
                    value={typing}
                    typed={typedNames}
                    people={people}
                    onPickTyped={(t) => {
                      setTyping(t.name);
                      setTypingKind(t.kind === "staff" ? "staff" : "worker");
                    }}
                    onPickPerson={(id) => {
                      setTyping(null);
                      if (!beneficiary) setBeneficiary(id);
                      else if (id !== beneficiary && !extras.includes(id)) setExtras([...extras, id]);
                    }}
                  />
                  <span className="text-xs text-(--ink-soft)">กรอกแค่ชื่อกับเวลา · HR จะใส่เงินค่า OT ในใบเอง แล้วอนุมัติ{typingKind === "staff" ? " · พนักงานที่ยังไม่มีในระบบ จ่ายเงินสด/โอนแยก ไม่เข้ารอบเงินเดือน (ไม่นับประกันสังคม/ภาษี)" : ""}</span>
                </div>
              )}
            </div>
          )}
          {groupMode && typing === null && realCount + pendingList.length < 30 && (
            <button type="button" className="-mt-2 self-start text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setTyping("")}>
              ＋ {workerOnly ? "คนงาน" : "คนงาน/พนักงาน"}ยังไม่มีในระบบ? พิมพ์ชื่อไว้ก่อน
            </button>
          )}
          {person?.isWorker && kind === "advance" && (
            <Notice tone="warn">
              <strong>คนงานรายวัน</strong> — จ่ายแล้วลงเป็น &quot;เบิกล่วงหน้า&quot; ในบัญชีค่าแรง หักคืนจากค่าแรงวันถัดไปเอง
            </Notice>
          )}

          {/* OT */}
          {kind === "ot" && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className={labelCls}>
                  <span className={labelText}>วันที่ทำ</span>
                  <input type="date" className={field} value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
                </label>
                <label className={labelCls}>
                  <span className={labelText}>เริ่ม</span>
                  <input type="time" className={field} value={otStart} onChange={(e) => setOtStart(e.target.value)} />
                </label>
                <label className={labelCls}>
                  <span className={labelText}>ถึง</span>
                  <input type="time" className={field} value={otEnd} onChange={(e) => setOtEnd(e.target.value)} />
                </label>
              </div>
              {otMinutes > 0 && <div className="-mt-2 text-xs text-(--ink-soft)">รวม {hoursText(otMinutes)}{otEnd <= otStart ? " (ข้ามเที่ยงคืน)" : ""}</div>}
              {/* คนงานรายวัน กับ พนักงานรายเดือน คิดคนละแบบ — แยกกล่องให้เห็นชัดตอนลงใบ (ผู้ใช้ 2/12/2569) */}
              {hasWorker && canSetWorkerRate && (
                <section className="flex flex-col gap-2.5 rounded-(--radius) border-2 border-amber-300 bg-amber-50/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-white">คนงานรายวัน</span>
                    <span className="text-sm font-semibold text-(--ink)">คิดจากค่าแรงรายวันของคนงานคนนั้น</span>
                  </div>
                  <div className="rounded-(--radius) bg-(--bg) px-3 py-2 text-sm text-(--ink)">
                    ค่าแรง/วัน ÷ ชั่วโมงทำงานปกติต่อวัน (ปกติ 8) = ค่าแรงต่อชั่วโมง × <b>อัตรา</b> × ชั่วโมงที่ทำ
                    {person?.isWorker && preview?.formula && preview.baseKind === "daily" && (
                      <div className="mt-1 text-xs text-(--ink-soft)">{person.name}: {preview.formula} = <b className="text-(--ink)">{baht(preview.amount ?? 0)}</b></div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className={labelText}>อัตรา OT ใบนี้</span>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="อัตรา OT คนงาน">
                      <button type="button" aria-pressed={workerPct === null && !customMult} onClick={() => { setWorkerPct(null); setCustomMult(""); }} className={`h-9 rounded-full px-3.5 text-sm ${workerPct === null && !customMult ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
                        ตามที่ตั้งไว้{person?.isWorker && workerPct === null && preview?.percent ? ` (${multText(preview.percent)})` : ""}
                      </button>
                      {WORKER_OT_PRESETS.map((pct) => (
                        <button key={pct} type="button" aria-pressed={workerPct === pct && !customMult} onClick={() => { setWorkerPct(pct); setCustomMult(""); }} className={`h-9 min-w-12 rounded-full px-3.5 text-sm tabular-nums ${workerPct === pct && !customMult ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
                          {multText(pct)}
                        </button>
                      ))}
                      <label className={`flex h-9 items-center gap-1 rounded-full px-3 text-sm ${customMult ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
                        ×
                        <input
                          inputMode="decimal"
                          aria-label="อัตราอื่น (เท่า)"
                          placeholder="อื่น ๆ"
                          value={customMult}
                          onChange={(e) => {
                            const v = e.target.value.replace(/[^\d.]/g, "").slice(0, 4);
                            setCustomMult(v);
                            setWorkerPct(v ? parseWorkerOtPercent(Number(v) * 100) : null);
                          }}
                          className="w-12 bg-transparent text-center outline-hidden placeholder:text-(--ink-soft)"
                        />
                      </label>
                    </div>
                    {customMult && workerPct === null && <span className="text-xs text-red-700">ใส่ได้ตั้งแต่ ×1 ถึง ×5 (เช่น 2.5)</span>}
                    <span className="text-xs text-(--ink-soft)">
                      ปกติใช้ “ตามที่ตั้งไว้” (ตั้งอัตราประจำรายคน/ทั้งบริษัทได้ที่ คนงานรายวัน › จ่ายเงิน › ตั้งค่าแรง) · เลือกอัตราอื่นเฉพาะใบนี้ เช่น วันหยุด ×2 · HR ปรับได้อีกตอนตรวจ
                    </span>
                  </div>
                  {hasSystemWorker && <span className="text-xs text-amber-900">คนงานในระบบ: อนุมัติแล้ว ค่า OT เข้าบัญชีค่าแรงของคนงานเอง จ่ายพร้อมค่าแรง — ไม่ต้องลงซ้ำที่หน้าคนงาน</span>}
                  {hasTypedWorker && <span className="text-xs text-amber-900">คนงานที่พิมพ์ชื่อไว้ (ยังไม่มีในระบบ): HR ใส่ค่าแรงตอนตรวจ ระบบคิดด้วยอัตราที่เลือกนี้ หรือ HR กรอกยอดเอง · อนุมัติแล้วจ่ายเงินสด/โอนแยก</span>}
                </section>
              )}
              {hasStaff && (
                <section className="flex flex-col gap-2.5 rounded-(--radius) border-2 border-(--brand-navy)/30 bg-(--bg-soft) p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-(--brand-navy) px-2.5 py-0.5 text-xs font-bold text-white">พนักงานรายเดือน</span>
                    <span className="text-sm font-semibold text-(--ink)">{hasSystemStaff ? "คิดจากเงินเดือน ÷ 30 ÷ 8 ชม. × ชั่วโมงที่ทำ" : "ยังไม่มีในระบบ — HR กรอกยอดเอง"}</span>
                  </div>
                  {hasTypedStaff && <span className="text-xs text-(--ink)">พนักงานที่พิมพ์ชื่อไว้: ไม่มีเงินเดือนในระบบให้คิด HR กรอกยอดตอนตรวจ · จ่ายเงินสด/โอนแยก ไม่เข้ารอบเงินเดือน</span>}
                  {!hasSystemStaff ? null : settings.otRateMode === "flat" ? (
                    <div className="text-xs text-(--ink-soft)">อัตราเดียว ตามที่บริษัทตั้งไว้ · ยอดเข้ารอบเงินเดือน</div>
                  ) : (
                    <label className={labelCls}>
                      <span className={labelText}>อัตรา OT</span>
                      <select className={field} value={rateId} onChange={(e) => setRateId(e.target.value)}>
                        {otRates.map((r) => (
                          <option key={r.id} value={r.id}>{r.label} · {r.percent}%</option>
                        ))}
                      </select>
                      <span className="text-xs text-(--ink-soft)">เปลี่ยนอัตราได้ที่เมนู ตั้งค่า · ยอดเข้ารอบเงินเดือน (ยอดเห็นเฉพาะเจ้าตัว / {ceo} / ผู้ดูแลเงินเดือน)</span>
                    </label>
                  )}
                </section>
              )}
              {canTypeOtMoney &&
                (otMoney === null ? (
                  <button type="button" className="self-start rounded-full border border-(--line) bg-(--bg) px-4 py-2 text-sm font-medium text-(--app-strong) hover:bg-(--bg-soft)" onClick={() => setOtMoney("")}>
                    ＋ รู้ค่า OT แล้ว? ใส่เงินเลย
                  </button>
                ) : (
                  <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3">
                    <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
                      <span className="font-semibold">ค่า OT ครั้งนี้</span>
                      <input inputMode="decimal" aria-label="ค่า OT ครั้งนี้" className={`${fieldNoW} w-32 text-right text-base`} value={otMoney} onChange={(e) => setOtMoney(e.target.value)} placeholder="0" autoFocus />
                      <span>บาท</span>
                    </label>
                    <span className="text-xs text-(--ink-soft)">HR จะเห็นยอดนี้ แก้ได้ และยังต้องกดอนุมัติ</span>
                    <button type="button" className="self-start text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setOtMoney(null)}>
                      ไม่รู้ ให้ HR ใส่
                    </button>
                  </div>
                ))}
              {manualOt && (
                <div className="rounded-(--radius) border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {preview?.needsManual} — ส่งได้เลย ไม่ต้องกรอกเงิน
                </div>
              )}
              <label className={labelCls}>
                <span className={labelText}>ทำอะไร</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ซ่อมปั๊มสระด่วนหลังเลิกงาน" maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>รายละเอียด <span className="font-normal text-(--ink-soft)">(ทำไมต้องทำนอกเวลา ใครสั่ง)</span></span>
                <textarea rows={3} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
              {placeFields}
              <FilePicker role="evidence" files={files} onChange={setFiles} label="หลักฐาน (ถ้ามี)" hint="ไม่บังคับ — HR ตรวจจากเวลาสแกนเข้า-ออกได้ ถ้ามีรูปงาน/แชทสั่งงานแนบไว้จะตรวจง่ายขึ้น" today={today} />
            </>
          )}

          {/* เบิกค่าใช้จ่าย */}
          {kind === "expense" && (
            <>
              {settings.noReceiptMax !== null && (
                <label className="flex items-start gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={noBill} onChange={(e) => setNoBill(e.target.checked)} />
                  <span>
                    ร้านไม่มีบิล (ตลาด / ร้านเล็ก)
                    <span className="block text-xs text-(--ink-soft)">กรอกใบรับรองแทนใบเสร็จ + ถ่ายรูปของที่ซื้อ · ใบละไม่เกิน {baht(settings.noReceiptMax)}</span>
                  </span>
                </label>
              )}
              {noBill ? (
                <div className="flex flex-col gap-3 rounded-(--radius) border border-amber-200 bg-amber-50/60 p-3">
                  <div className="text-sm font-semibold text-(--ink)">ใบรับรองแทนใบเสร็จรับเงิน</div>
                  <label className={labelCls}>
                    <span className={labelText}>ซื้อจากร้าน / คนขาย</span>
                    <input className={field} value={nrSeller} onChange={(e) => setNrSeller(e.target.value)} placeholder="เช่น แผงผักป้าแดง ตลาดเช้าบ่อผุด" maxLength={120} />
                  </label>
                  <label className={labelCls}>
                    <span className={labelText}>ที่ตั้งร้าน <span className="font-normal text-(--ink-soft)">(ถ้ามี)</span></span>
                    <input className={field} value={nrAddress} onChange={(e) => setNrAddress(e.target.value)} maxLength={200} />
                  </label>
                  <label className={labelCls}>
                    <span className={labelText}>ทำไมไม่มีบิล</span>
                    <select className={field} value={nrReason} onChange={(e) => setNrReason(e.target.value)}>
                      {NO_RECEIPT_REASONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <FilePicker role="evidence" files={files} onChange={setFiles} label="รูปของที่ซื้อ หรือรูปหน้าร้าน *" hint="แทนบิล — ให้เห็นของและจำนวนชัด ๆ" today={today} />
                  <span className="text-xs text-(--ink-soft)">รายการและยอดด้านล่างคือรายการในใบรับรอง · คนยื่นเป็นผู้รับรอง</span>
                </div>
              ) : (
              <FilePicker
                role="receipt"
                files={files}
                onChange={setFiles}
                label="ใบเสร็จ (อย่างน้อย 1 ใบ)"
                hint="ถ่ายให้เห็นยอดและวันที่ชัด ๆ — ระบบอ่านยอดให้"
                claimDate={workDate}
                today={today}
                maxAgeDays={settings.receiptMaxAgeDays}
                onAiRead={(f) => {
                  if (f.ai?.date && f.ai.date <= today) setWorkDate(f.ai.date);
                  // แต่ละใบเสร็จ = หนึ่งรายการ (เติมช่องว่างก่อน ไม่มีค่อยเพิ่มแถว) — แก้เองได้ทุกช่อง
                  const line = { item: f.ai?.vendor ?? "", amount: f.ai?.amount ? String(f.ai.amount) : "" };
                  // พิมพ์รายการยอดเดียวกันไว้ก่อนแนบใบเสร็จ = รายการเดียวกัน ไม่เพิ่มแถวซ้ำ
                  // (เจอในเทส: พิมพ์ "แท็กซี่ 450" แล้วแนบใบเสร็จ Grab 450 → ขอเบิก 900)
                  const aiAmount = f.ai?.amount ?? 0;
                  const already = aiAmount > 0 ? (receiptAmountsRead.current.get(aiAmount) ?? 0) : 0;
                  if (aiAmount > 0) receiptAmountsRead.current.set(aiAmount, already + 1);
                  setLines((ls) => {
                    if (aiAmount > 0) {
                      const same = ls.map((l, i) => (Math.abs(parseMoney(l.amount) - aiAmount) < 0.005 ? i : -1)).filter((i) => i >= 0);
                      const typed = same[already];
                      if (typed !== undefined) return ls.map((l, i) => (i === typed && !l.item ? { ...l, item: line.item } : l));
                    }
                    const empty = ls.findIndex((l) => !l.item && !l.amount);
                    return empty >= 0 ? ls.map((l, i) => (i === empty ? line : l)) : [...ls, line];
                  });
                  setTitle((t) => t || f.ai?.vendor || "");
                }}
              />
              )}
              <label className={labelCls}>
                <span className={labelText}>เบิกค่าอะไร</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ค่าทางด่วน ไป–กลับ ร้านอะไหล่" maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>หมวด</span>
                <select className={field} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="หมวดค่าใช้จ่าย">
                  <option value="">— เลือกหมวด —</option>
                  {PETTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className={labelCls}>
                <span className={labelText}>วันที่จ่าย (ตามใบเสร็จ)</span>
                <input type="date" className={field} value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
              </label>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-(--ink)">รายการ</span>
                  {properties.length > 1 && (
                    <label className="flex items-center gap-2 text-xs text-(--ink-soft)">
                      <input type="checkbox" className="h-4 w-4" checked={multiHouse} onChange={(e) => setMultiHouse(e.target.checked)} /> ซื้อให้หลายบ้าน (เลือกบ้านต่อรายการ)
                    </label>
                  )}
                </div>
                {lines.map((l, i) => (
                  <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
                    {multiHouse && (
                      <select className={`${fieldNoW} w-full sm:w-40`} value={l.propertyId ?? ""} aria-label={`บ้านของรายการที่ ${i + 1}`} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, propertyId: e.target.value } : x)))}>
                        <option value="">บ้าน…</option>
                        {properties.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    )}
                    <input className={`${fieldNoW} min-w-0 flex-1`} placeholder="รายการ" value={l.item} aria-label={`รายการที่ ${i + 1}`} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)))} />
                    <input className={`${fieldNoW} w-28 shrink-0 text-right`} inputMode="decimal" placeholder="บาท" value={l.amount} aria-label={`จำนวนเงินรายการที่ ${i + 1}`} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                    {lines.length > 1 && (
                      <button type="button" aria-label="ลบรายการ" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-(--radius) border border-(--line) text-(--ink-soft) hover:bg-(--bg-soft)" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="inline-flex items-center gap-1 self-start text-sm font-medium text-(--app-strong) hover:underline" onClick={() => setLines([...lines, { item: "", amount: "" }])}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> เพิ่มรายการ
                </button>
              </div>
              {placeFields}
              <label className={labelCls}>
                <span className={labelText}>หมายเหตุ <span className="font-normal text-(--ink-soft)">(ถ้ามี)</span></span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
            </>
          )}

          {/* เบิกเงินไปก่อน */}
          {kind === "cash_advance" && (
            <>
              <label className={labelCls}>
                <span className={labelText}>เอาไปซื้ออะไร</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ซื้ออะไหล่ปั๊มสระ BS-M1" maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>ขอเงิน (บาท)</span>
                <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </label>
              <label className={labelCls}>
                <span className={labelText}>หมวด</span>
                <select className={field} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="หมวดค่าใช้จ่าย">
                  <option value="">— เลือกหมวด —</option>
                  {PETTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              {placeFields}
              <label className={labelCls}>
                <span className={labelText}>รายละเอียด</span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
              <Notice>ได้เงินแล้ว ซื้อเสร็จต้อง<strong>ส่งใบเสร็จ + คืนเงินทอนภายใน {settings.clearDueDays} วัน</strong> — ระบบเตือนเมื่อใกล้ครบกำหนด</Notice>
              <FilePicker role="evidence" files={files} onChange={setFiles} label="ไฟล์ประกอบ (ถ้ามี)" hint="ใบเสนอราคา รูปของที่จะซื้อ" today={today} />
            </>
          )}

          {/* เบิกล่วงหน้า */}
          {kind === "advance" && (
            <>
              <label className={labelCls}>
                <span className={labelText}>จำนวนเงิน (บาท)</span>
                <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </label>
              <label className={labelCls}>
                <span className={labelText}>เหตุผล</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ค่ารักษาลูก" maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>รายละเอียดเพิ่ม <span className="font-normal text-(--ink-soft)">(เห็นเฉพาะผู้อนุมัติ/HR)</span></span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
              <FilePicker role="evidence" files={files} onChange={setFiles} label="ไฟล์ประกอบ (ถ้ามี)" today={today} />
            </>
          )}

          {/* ช่าง/ร้านภายนอก */}
          {kind === "contractor" && (
            <>
              <label className={labelCls}>
                <span className={labelText}>จ้างทำอะไร</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ล้างแอร์ + เติมน้ำยา 3 เครื่อง" maxLength={160} />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className={labelCls}>
                  <span className={labelText}>วันที่ทำงาน</span>
                  <input type="date" className={field} value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
                </label>
                <label className={labelCls}>
                  <span className={labelText}>ค่าจ้าง (ก่อน VAT)</span>
                  <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex h-11 items-center gap-2 rounded-(--radius) border border-(--line) px-3 text-sm">
                  <input type="checkbox" checked={vatOn} onChange={(e) => setVatOn(e.target.checked)} className="h-4 w-4" />
                  ร้านนี้จด VAT (บวก VAT {settings.vatPercent}%)
                </label>
                <label className={labelCls}>
                  <span className="sr-only">หัก ณ ที่จ่าย</span>
                  <select className={field} value={whtPercent} onChange={(e) => setWhtPercent(Number(e.target.value))} aria-label="หัก ณ ที่จ่าย">
                    {[...new Set([...settings.whtRates, whtPercent])].sort((a, b) => a - b).map((w) => (
                      <option key={w} value={w}>{w === 0 ? "ไม่หัก ณ ที่จ่าย" : `หัก ณ ที่จ่าย ${w}%`}</option>
                    ))}
                  </select>
                </label>
              </div>
              {settings.whtBorneAllowed && whtPercent > 0 && (
                <label className={`flex items-start gap-2 rounded-(--radius) border px-3 py-2.5 text-sm ${whtBorne ? "border-amber-300 bg-amber-50" : "border-(--line)"}`}>
                  <input type="checkbox" checked={whtBorneTick} onChange={(e) => setWhtBorne(e.target.checked)} className="mt-0.5 h-4 w-4" />
                  <span>
                    <span className="font-semibold text-(--ink)">จ่ายร้านไปเต็มจำนวนแล้ว ไม่ได้หัก {whtPercent}%</span>
                    <span className="block text-xs text-(--ink-soft)">บริษัทต้องออกภาษีให้เอง (เสียเพิ่ม) · ใบนี้ต้องให้ {ceoText("CEO", ceo)} อนุมัติ · ใส่ค่าจ้างที่จ่ายร้านไปจริง · ใบนี้จะคืนเงินให้คนที่สำรองจ่าย</span>
                  </span>
                </label>
              )}
              {placeFields}
              <label className={labelCls}>
                <span className={labelText}>รายละเอียด</span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={whtBorne ? "ใครสำรองจ่าย ทำไมจ่ายไปก่อน (เช่น ซ่อมด่วน ช่างไม่รอ)" : undefined} />
              </label>
              <FilePicker role="evidence" files={files} onChange={setFiles} label="หลักฐาน (อย่างน้อย 1)" hint="ใบเสนอราคา ใบแจ้งหนี้ ใบเสร็จ รูปงาน" today={today} />
            </>
          )}
        </div>

        {/* ───────── สรุป ───────── */}
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 lg:sticky lg:top-4">
          <div className="flex flex-col gap-2.5 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-(--ink)">สรุปยอด</span>
              {checking && <Loader2 className="h-4 w-4 animate-spin text-(--ink-soft)" aria-label="กำลังคำนวณ" />}
            </div>
            {kind === "ot" && (
              <>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-(--ink-soft)">เวลา</span>
                  <span className="text-(--ink)">{otMinutes ? `${otStart}–${otEnd} · ${hoursText(otMinutes)}` : "—"}</span>
                </div>
                {groupCount > 0 ? (
                  <div className="flex flex-col gap-1.5 border-t border-(--line) pt-2">
                    <span className="text-xs font-semibold text-(--ink)">ค่า OT รายคน · {groupCount} ใบ{groupCount > 1 ? " ไม่หารกัน" : ""}</span>
                    {[...(effectiveBeneficiary ? [effectiveBeneficiary] : []), ...extraIds].map((id, i) => {
                      const pv = i === 0 && id === effectiveBeneficiary ? preview : extraPreviews[id];
                      const who = people.find((x) => x.userId === id);
                      const bad = pv && pv.blocks.length > 0;
                      const noSalary = pv?.baseKind === "manual";
                      return (
                        <div key={id} className="flex items-baseline justify-between gap-2 text-sm">
                          <span className={`min-w-0 truncate ${bad ? "text-red-700" : "text-(--ink)"}`}>{who?.name ?? ""}</span>
                          <span className={`shrink-0 tabular-nums ${noSalary && !bad ? "text-amber-700" : "text-(--ink)"}`}>
                            {!pv ? "…" : bad ? "ติดปัญหา" : noSalary ? "HR ใส่ยอด" : pv.payHidden ? "คิดจากเงินเดือน" : baht(pv.amount ?? 0)}
                          </span>
                        </div>
                      );
                    })}
                    {pendingList.map((n) => (
                      <div key={`p-${n}`} className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate text-(--ink)">{n}</span>
                        {typedOtMoney !== null ? <span className="shrink-0 tabular-nums text-(--ink)">{baht(typedOtMoney)}</span> : <span className="shrink-0 text-amber-700">HR ใส่ยอด</span>}
                      </div>
                    ))}
                    <span className="text-[11px] text-(--ink-soft)">ยอดของพนักงานประจำเห็นเฉพาะเจ้าตัว / {ceo} / ผู้ดูแลเงินเดือน</span>
                  </div>
                ) : (
                <>
                {preview?.formula && typedOtMoney === null && <div className="rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-xs text-(--ink-soft)">{preview.formula}</div>}
                {typedOtMoney !== null ? (
                  <MoneyRow strong label="ค่า OT" value={typedOtMoney} hint="ยอดที่คุณใส่ · HR แก้ได้ตอนตรวจ" />
                ) : person && preview?.payHidden ? (
                  <div className="border-t border-(--line) pt-2 text-sm text-(--ink-soft)">
                    ค่า OT: ระบบคิดจากเงินเดือนให้เอง ({preview.rateLabel ?? `${preview.percent ?? ""}%`}) — ยอดเงินเห็นเฉพาะเจ้าตัว / {ceo} / ผู้ดูแลเงินเดือน
                  </div>
                ) : person && manualOt ? (
                  <div className="flex items-center justify-between border-t border-(--line) pt-2 text-sm">
                    <span className="font-semibold text-(--ink)">ค่า OT</span>
                    <span className="text-amber-700">HR ใส่ยอดตอนตรวจ</span>
                  </div>
                ) : person ? (
                  <MoneyRow strong label="ค่า OT" value={Number.isFinite(otAmount ?? NaN) ? (otAmount as number) : 0} hint={person.isWorker ? "คิดตามค่าแรงในโมดูลคนงาน" : preview?.rateLabel ?? undefined} />
                ) : (
                  <div className="border-t border-(--line) pt-2 text-sm text-(--ink-soft)">เลือกคนที่ทำ OT ก่อน ระบบจะคิดค่า OT ให้</div>
                )}
                </>
                )}
              </>
            )}
            {kind === "expense" && (
              <>
                {lines.filter((l) => l.item || l.amount).map((l, i) => (
                  <MoneyRow key={i} label={l.item || `รายการ ${i + 1}`} value={Number.isFinite(parseMoney(l.amount)) ? parseMoney(l.amount) : 0} />
                ))}
                <MoneyRow strong label="ขอเบิกรวม" value={linesTotal} />
                {mismatch && <Notice tone="warn">{mismatch}</Notice>}
              </>
            )}
            {(kind === "cash_advance" || kind === "advance") && <MoneyRow strong label={kind === "advance" ? "เบิกล่วงหน้า" : "ขอเงินไปซื้อของ"} value={Number.isFinite(parseMoney(amount)) ? parseMoney(amount) : 0} />}
            {kind === "advance" && advanceRound && !person?.isWorker && (
              <div className="rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-xs font-medium text-(--ink)">{advanceRound}</div>
            )}
            {kind === "advance" && preview && (
              <div className="rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-xs text-(--ink-soft)">
                {preview.cap === null ? `ไม่จำกัดยอด${preview.capLabel ? ` · ${preview.capLabel}` : ""}` : `เพดาน${preview.capLabel ?? "เดือนนี้"} ${baht(preview.cap)} · ใช้ไปแล้ว ${baht(preview.capUsed)} · เหลือ ${baht(Math.max(0, preview.cap - preview.capUsed))}`}
                {preview.countMax !== null && <div>เบิกไปแล้ว {preview.countUsed} จาก {preview.countMax} ครั้งในรอบนี้</div>}
              </div>
            )}
            {kind === "contractor" && borne && (
              <>
                <MoneyRow label="ค่าจ้างที่จ่ายร้านไป (ก่อน VAT)" value={borne.paidBase} />
                {borne.vat > 0 && <MoneyRow label={`VAT ${borne.vatPercent}%`} value={borne.vat} />}
                <MoneyRow strong label="จ่ายร้านไปแล้ว (คืนคนสำรองจ่าย)" value={borne.paid} />
                <MoneyRow label={`บริษัทออกภาษีให้ ${borne.whtPercent}%`} hint={`${baht(borne.paidBase)} × ${borne.whtPercent}/${100 - borne.whtPercent} · บริษัทนำส่งเอง · 50 ทวิ เงินได้ ${baht(borne.income)}`} value={borne.tax} />
                <MoneyRow label="ค่าใช้จ่ายบริษัทรวม" value={borne.cost} />
              </>
            )}
            {kind === "contractor" && breakdown && !borne && (
              <>
                <MoneyRow label="ค่าจ้าง (ก่อน VAT)" value={breakdown.base} />
                {breakdown.vat > 0 && <MoneyRow label={`VAT ${breakdown.vatPercent}%`} value={breakdown.vat} />}
                <MoneyRow label="ยอดตามบิลร้าน" value={breakdown.gross} />
                {breakdown.wht > 0 && <MoneyRow label={`หัก ณ ที่จ่าย ${breakdown.whtPercent}%`} hint="คิดจากยอดก่อน VAT · บริษัทนำส่งสรรพากรแทนร้าน" value={breakdown.wht} minus />}
                <MoneyRow strong label="จ่ายให้ร้านจริง" value={breakdown.net} />
              </>
            )}
          </div>

          {preview?.limit && (
            <div className={`rounded-(--radius-lg) border p-4 text-sm ${preview.limit.auto ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
              <div className="text-xs text-(--ink-soft)">วงเงินของ{onBehalf && person ? ` ${person.name}` : "ฉัน"} · {preview.limit.name}</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-(--ink)">เหลือ {baht(preview.limit.left)}</div>
              <div className="text-xs text-(--ink-soft)">จาก {baht(preview.limit.perWeek)} ต่อสัปดาห์ · ครั้งละไม่เกิน {baht(preview.limit.perRequest)}</div>
              <div className={`mt-2 font-semibold ${preview.limit.auto ? "text-emerald-800" : "text-amber-900"}`}>
                {preview.limit.auto ? "อยู่ในวงเงิน · ผ่านทันที ไม่ต้องรออนุมัติ" : (preview.limit.reason ?? "ใส่ยอดเพื่อดูว่าอยู่ในวงเงินไหม")}
              </div>
            </div>
          )}

          {preview?.approverLevel && !preview.limit?.auto && (
            <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 text-sm">
              <div className="font-bold text-(--ink)">ใครอนุมัติ</div>
              <div className="mt-1 text-(--ink-soft)">
                {preview.approverLevel === "ceo" ? ceo : "HR"}
                {preview.approverNames.length > 0 ? ` · ${preview.approverNames.join(", ")}` : ""}
              </div>
              {preview.needCeo && (
                <div className="mt-1 text-(--ink-soft)">
                  → แล้วต่อ {ceo}{preview.ceoNames.length > 0 ? ` · ${preview.ceoNames.join(", ")}` : ""}
                  <span className="block text-xs">ยอดเกินเกณฑ์ที่บริษัทตั้งไว้</span>
                </div>
              )}
              {kind === "ot" && <div className="mt-1 text-xs text-(--ink-soft)">HR ตรวจว่าทำจริง (ดูเวลาสแกน + หลักฐาน)</div>}
            </div>
          )}

          {blocks.map((b, i) => (
            <Notice key={`b${i}`} tone="danger">{b}</Notice>
          ))}
          {(preview?.warns ?? []).map((w, i) => (
            <Notice key={`w${i}`} tone="warn">{w}</Notice>
          ))}
          {error && <Notice tone="danger">{error}</Notice>}

          <button
            type="button"
            onClick={submit}
            disabled={saving || badMult || blocks.length > 0 || fileBlock || (groupCount > 0 && extraChecking) || total <= 0 && kind !== "ot"}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-base font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {editId ? `บันทึกการแก้ไข${total > 0 ? ` ${baht(total)}` : ""}` : kind === "ot" ? (groupCount > 0 ? `ส่งให้ HR (${groupCount} คน)` : "ส่งให้ HR ตรวจ") : preview?.limit?.auto ? `ส่งคำขอ ${baht(total)} · ผ่านทันที` : `ส่งขออนุมัติ${total > 0 ? ` ${baht(total)}` : ""}`}
          </button>
          <p className="text-center text-xs text-(--ink-soft)">
            {thaiDate(workDate)} · แก้ไขได้จนกว่าจะมีคนอนุมัติ
          </p>
        </aside>
      </div>
    </div>
  );
}

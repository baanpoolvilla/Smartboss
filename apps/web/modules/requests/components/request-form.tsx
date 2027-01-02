"use client";

import { emailLabel } from "@/lib/no-email";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2, X } from "lucide-react";

import { toast } from "sonner";
import { hideTypedNameAction } from "../hide-name-actions";
import { createOtGroupAction, createRequestAction, previewRequestAction, updateRequestAction, type Preview, type UploadedFile } from "../actions";
import {
  kindMeta,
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
import { useTranslations } from "next-intl";
import { errorText } from "@/lib/error-text";
import { labelIn } from "@/lib/area-tx/labels";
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
  const tx = useTranslations("req");
  const en = tx.raw("lang") === "en";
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
    const own = p.blocks.map((b) => `${nameOfPerson(id)}: ${errorText(b)}`);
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
  // ชื่อที่เคยลงไว้ (ยังไม่มีในระบบ) — อยู่ในรายการเดียวกับช่อง "ใครทำ OT" แยกหัวข้อ กดเลือกได้เลยไม่ต้องพิมพ์ใหม่
  // (ผู้ใช้ 21/12/2569) · ชื่อหายไปเองเมื่อผูกกับคนในระบบแล้ว · ✕ ท้ายแถว = ซ่อนชื่อ (พิมพ์ผิด/เขาออก) ใบเก่าไม่ถูกแตะ
  const [forgotten, setForgotten] = useState<string[]>([]);
  const rememberedPool = typedNames
    .filter((t) => (t.kind === "worker" || t.kind === "staff") && (!workerOnly || t.kind === "worker") && !forgotten.includes(t.name) && !pendingNames.some((n) => n.trim().toLowerCase() === t.name.trim().toLowerCase()))
    .slice(0, 200);
  const forget = async (t: TypedName) => {
    setForgotten((f) => [...f, t.name]);
    const res = await hideTypedNameAction(t.name).catch(() => ({ ok: false as const }));
    if (!res.ok) {
      setForgotten((f) => f.filter((n) => n !== t.name));
      toast.error(en ? "Could not remove the name, try again" : "ลบชื่อออกไม่สำเร็จ ลองอีกครั้ง");
    }
  };
  const addRemembered = (t: TypedName) => {
    if (pendingNames.includes(t.name)) return;
    setPendingNames([...pendingNames, t.name]);
    setPendingStaff(t.kind === "staff" ? [...pendingStaff.filter((x) => x !== t.name), t.name] : pendingStaff.filter((x) => x !== t.name));
    setTyping(null);
  };
  const TYPED_PREFIX = "typed:";
  const typedItems: PickItem[] = groupMode
    ? rememberedPool.map((t) => ({
        id: `${TYPED_PREFIX}${t.name}`,
        name: t.name,
        sub: t.kind === "worker" ? (en ? "Worker · entered before" : "คนงาน · เคยลงไว้") : en ? "Employee · entered before" : "พนักงาน · เคยลงไว้",
        group: en ? "Not in the system (entered before)" : "ยังไม่มีในระบบ (เคยลงไว้)",
        removable: true,
      }))
    : [];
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
  // คำเตือนของคนที่เพิ่มมาด้วย (เช่น ไม่มีเวลาเข้างาน) — ข้อความซ้ำกับคนแรกไม่ต้องขึ้นสองรอบ
  const extraWarns = [...new Set(extraIds.flatMap((id) => extraPreviews[id]?.warns ?? []))].filter((w) => !preview?.warns.includes(w));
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
        const m = kindMeta(k, en);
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
              <KindChip kind={k} en={en} />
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
        <h2 className="text-base font-bold text-(--ink)">{tx.raw("k473")}</h2>
        {picker}
      </div>
    );
  }

  const pendingKinds = (["worker", "staff"] as const).filter((k) => kind !== "advance" || settings.advanceRules.who === "all" || settings.advanceRules.who === k);
  const pendingBox = (
    <div className="flex flex-col gap-2 rounded-(--radius) border border-amber-300 bg-amber-50 p-3">
      <label className={labelCls}>
        <span className={labelText}>{tx.raw("k474")}</span>
        <input className={field} value={pendingName ?? ""} onChange={(e) => setPendingName(e.target.value)} placeholder={tx.raw("k475")} maxLength={120} autoFocus />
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
      <div className="flex flex-wrap gap-2" role="group" aria-label={tx.raw("k476")}>
        {pendingKinds.map((k) => (
          <button key={k} type="button" aria-pressed={pendingKind === k} onClick={() => setPendingKind(k)} className={`h-9 rounded-full px-3.5 text-sm ${pendingKind === k ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
            {k === "worker" ? tx.raw("k477") : tx.raw("k478")}
          </button>
        ))}
      </div>
      <span className="text-xs text-(--ink-soft)">{tx.raw("k479")}{kind === "advance" ? tx("k480", { p0: String(ceo) }) : ""}</span>
      <button type="button" className="self-start text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setPendingName(null)}>{tx.raw("k481")}</button>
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
      >{tx.raw("k482")}</button>
    ) : null;

  // รายชื่อสำหรับช่องค้นหา — บรรทัดรองแยกคนชื่อซ้ำ (แผนก · บทบาท · อีเมล)
  const peopleItems = (exclude: string | null): PickItem[] =>
    people
      .filter((p) => p.userId !== exclude)
      .map((p) => ({
        id: p.userId,
        name: p.name,
        badge: p.isWorker ? tx.raw("k483") : undefined,
        sub: [p.departmentName, p.isWorker ? tx.raw("k484") : p.roleLabel, emailLabel(p.email ?? "")].filter(Boolean).join(" · "),
        keywords: p.email ?? "",
      }));
  // คนงานเลือกได้เฉพาะ OT (ผู้ใช้ 30/12/2569) — ใบเดิมที่ยื่นให้คนงานไว้แล้วยังแสดงคนนั้น
  const staffItems = (exclude: string | null): PickItem[] =>
    peopleItems(exclude).filter((i) => i.id === beneficiary || !people.find((p) => p.userId === i.id)?.isWorker);
  // ใบ OT: คนในระบบ + ชื่อที่เคยลงไว้ (ยังไม่มีในระบบ) ในรายการเดียว แยกหัวข้อให้ชัด — ไม่มีชื่อที่เคยลงไว้ = รายการเดิมไม่แบ่งกลุ่ม
  const otItems = (base: PickItem[]): PickItem[] => (typedItems.length > 0 ? [...base.map((i) => ({ ...i, group: en ? "In the system" : "ในระบบ" })), ...typedItems] : base);
  const pickPerson = (id: string, inSystem: (id: string) => void) => {
    if (!id.startsWith(TYPED_PREFIX)) return inSystem(id);
    const t = rememberedPool.find((x) => x.name === id.slice(TYPED_PREFIX.length));
    if (t) addRemembered(t);
  };
  const forgetById = (id: string) => {
    const t = rememberedPool.find((x) => x.name === id.slice(TYPED_PREFIX.length));
    if (t) void forget(t);
  };

  const placeFields = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <PersonPicker
        label={tx.raw("k485")}
        placeholder={tx.raw("k486")}
        emptyText={tx.raw("k487")}
        allowClear
        items={properties.map((p) => ({ id: p.id, name: p.name, sub: "" }))}
        value={propertyId}
        onChange={(v) => {
          setPropertyId(v);
          setWorkOrderId("");
        }}
      />
      <PersonPicker
        label={tx.raw("k488")}
        placeholder={tx.raw("k489")}
        emptyText={tx.raw("k490")}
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
          <KindChip kind={kind} en={en} />
          <span className="text-sm font-bold text-(--ink)">{tx.raw("k491")}{kindMeta(kind, en).label}</span>
          <span className="ml-auto text-xs text-(--ink-soft)">{tx.raw("k492")}</span>
        </div>
      ) : (
      <details className="group rounded-(--radius-lg) border border-(--line) bg-(--bg)">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3">
          <span className="flex items-center gap-2">
            <KindChip kind={kind} en={en} />
            <span className="text-sm font-bold text-(--ink)">{kindMeta(kind, en).label}</span>
          </span>
          <span className="text-xs font-medium text-(--app-strong)">{tx.raw("k493")}</span>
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
                label={tx.raw("k494")}
                placeholder={tx.raw("k495")}
                emptyText={tx.raw("k496")}
                allowClear
                items={vendors.map((v) => ({ id: v.id, name: v.name, sub: [v.whtPercent ? tx("k497", { p0: String(v.whtPercent) }) : tx.raw("k498"), v.vatRegistered ? tx.raw("k499") : ""].filter(Boolean).join(" · ") }))}
                value={vendorId}
                onChange={(v) => {
                  setVendorId(v);
                  if (v) setVendorName("");
                }}
              />
              {!vendorId && (
                <input className={field} placeholder={tx.raw("k500")} value={vendorName} onChange={(e) => setVendorName(e.target.value)} aria-label={tx.raw("k501")} />
              )}
              {canManageVendors && (
                <Link href="/requests/vendors" className="self-start text-xs font-medium text-(--app-strong) underline-offset-2 hover:underline">{tx.raw("k502")}</Link>
              )}
            </div>
          ) : selfKind ? (
            <div className="flex flex-col gap-2">
              {!onBehalf ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm">
                  <span>{tx.raw("k503")}<strong>{me.name}</strong>{tx.raw("k504")}</span>
                  {canFileOthers && (
                    <button type="button" className="text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setOnBehalf(true)}>{tx.raw("k505")}</button>
                  )}
                </div>
              ) : pendingActive ? (
                pendingBox
              ) : (
                <PersonPicker label={tx.raw("k506")} items={staffItems(null)} value={beneficiary} onChange={setBeneficiary} />
              )}
              {onBehalf && pendingLink}
            </div>
          ) : kind === "advance" && pendingActive ? (
            pendingBox
          ) : (
            <PersonPicker
              label={kind === "ot" ? tx.raw("k507") : tx.raw("k508")}
              items={kind === "advance" && settings.advanceRules.who !== "all" ? peopleItems(me.userId).filter((i) => !!people.find((p) => p.userId === i.id)?.isWorker === (settings.advanceRules.who === "worker")) : kind === "ot" ? otItems(peopleItems(me.userId)) : staffItems(me.userId)}
              value={beneficiary}
              onChange={kind === "ot" ? (v) => pickPerson(v, setBeneficiary) : setBeneficiary}
              onRemove={kind === "ot" ? forgetById : undefined}
              hint={kind === "ot" ? tx.raw("k509") : kind === "advance" && settings.advanceRules.who !== "all" ? (settings.advanceRules.who === "worker" ? tx.raw("k510") : tx.raw("k511")) : tx.raw("k512")}
            />
          )}
          {kind === "advance" && pendingLink}
          {groupMode && (effectiveBeneficiary || pendingList.length > 0 || typing !== null) && (
            <div className="flex flex-col gap-2 rounded-(--radius) border border-dashed border-(--line) p-3">
              {pendingList.length > 0 && (
                <ul className="flex flex-col gap-1.5" aria-label={tx.raw("k513")}>
                  {pendingList.map((n) => (
                    <li key={n} className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius) bg-amber-50 px-3 py-1.5 text-sm">
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-semibold text-(--ink)">{n}</span>
                        <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{pendingStaff.includes(n) ? tx.raw("k514") : tx.raw("k515")}{tx.raw("k516")}</span>
                      </span>
                      <button
                        type="button"
                        aria-label={tx("k517", { p0: String(n) })}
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
                <ul className="flex flex-col gap-1.5" aria-label={tx.raw("k518")}>
                  {extraIds.map((id) => {
                    const p = people.find((x) => x.userId === id);
                    return (
                      <li key={id} className="flex items-center justify-between gap-2 rounded-(--radius) bg-(--bg-soft) px-3 py-1.5 text-sm">
                        <span className="min-w-0 truncate">
                          <span className="font-semibold text-(--ink)">{p?.name ?? id}</span>
                          {p?.isWorker && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">{tx.raw("k519")}</span>}
                        </span>
                        <button
                          type="button"
                          aria-label={tx("k520", { p0: String(p?.name ?? "") })}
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
                  label={realCount + pendingList.length > 1 ? tx("k521", { p0: String(realCount + pendingList.length) }) : tx.raw("k522")}
                  placeholder={tx.raw("k523")}
                  items={otItems(peopleItems(me.userId).filter((i) => i.id !== effectiveBeneficiary && !extras.includes(i.id)))}
                  value=""
                  onChange={(v) => v && pickPerson(v, (id) => setExtras([...extras, id]))}
                  onRemove={forgetById}
                  hint={tx.raw("k524")}
                />
              )}
              {typing !== null && (
                <div className="flex flex-col gap-1.5 text-sm">
                  <label htmlFor="pending-name" className="font-semibold text-(--ink)">{tx.raw("k525")}</label>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={tx.raw("k526")}>
                    {(workerOnly ? (["worker"] as const) : (["worker", "staff"] as const)).map((k) => (
                      <button key={k} type="button" aria-pressed={typingKind === k} onClick={() => setTypingKind(k)} className={`h-9 rounded-full px-3.5 text-sm ${typingKind === k ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>
                        {k === "worker" ? tx.raw("k527") : tx.raw("k528")}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      id="pending-name"
                      autoFocus
                      className={`${fieldNoW} min-w-0 flex-1`}
                      placeholder={tx.raw("k529")}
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
                    >{tx.raw("k530")}</button>
                    <button type="button" className="h-11 shrink-0 rounded-(--radius) border border-(--line) px-3 text-sm text-(--ink-soft)" onClick={() => setTyping(null)}>{tx.raw("k531")}</button>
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
                  <span className="text-xs text-(--ink-soft)">{tx.raw("k532")}{typingKind === "staff" ? tx.raw("k533") : ""}</span>
                </div>
              )}
            </div>
          )}
          {groupMode && typing === null && realCount + pendingList.length < 30 && (
            <button type="button" className="-mt-2 self-start text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setTyping("")}>
              ＋ {workerOnly ? tx.raw("k534") : tx.raw("k535")}{tx.raw("k536")}</button>
          )}
          {person?.isWorker && kind === "advance" && (
            <Notice tone="warn">
              <strong>{tx.raw("k537")}</strong>{tx.raw("k538")}</Notice>
          )}

          {/* OT */}
          {kind === "ot" && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className={labelCls}>
                  <span className={labelText}>{tx.raw("k539")}</span>
                  <input type="date" className={field} value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
                </label>
                <label className={labelCls}>
                  <span className={labelText}>{tx.raw("k540")}</span>
                  <input type="time" className={field} value={otStart} onChange={(e) => setOtStart(e.target.value)} />
                </label>
                <label className={labelCls}>
                  <span className={labelText}>{tx.raw("k541")}</span>
                  <input type="time" className={field} value={otEnd} onChange={(e) => setOtEnd(e.target.value)} />
                </label>
              </div>
              {otMinutes > 0 && <div className="-mt-2 text-xs text-(--ink-soft)">{tx.raw("k542")}{hoursText(otMinutes, en)}{otEnd <= otStart ? tx.raw("k543") : ""}</div>}
              {/* คนงานรายวัน กับ พนักงานรายเดือน คิดคนละแบบ — แยกกล่องให้เห็นชัดตอนลงใบ (ผู้ใช้ 2/12/2569) */}
              {hasWorker && canSetWorkerRate && (
                <section className="flex flex-col gap-2.5 rounded-(--radius) border-2 border-amber-300 bg-amber-50/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-white">{tx.raw("k544")}</span>
                    <span className="text-sm font-semibold text-(--ink)">{tx.raw("k545")}</span>
                  </div>
                  <div className="rounded-(--radius) bg-(--bg) px-3 py-2 text-sm text-(--ink)">{tx.raw("k546")}<b>{tx.raw("k547")}</b>{tx.raw("k548")}{person?.isWorker && preview?.formula && preview.baseKind === "daily" && (
                      <div className="mt-1 text-xs text-(--ink-soft)">{person.name}: {preview.formula} = <b className="text-(--ink)">{baht(preview.amount ?? 0)}</b></div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className={labelText}>{tx.raw("k549")}</span>
                    <div className="flex flex-wrap gap-2" role="group" aria-label={tx.raw("k550")}>
                      <button type="button" aria-pressed={workerPct === null && !customMult} onClick={() => { setWorkerPct(null); setCustomMult(""); }} className={`h-9 rounded-full px-3.5 text-sm ${workerPct === null && !customMult ? "bg-(--brand-navy) font-semibold text-white" : "border border-(--line) bg-(--bg)"}`}>{tx.raw("k551")}{person?.isWorker && workerPct === null && preview?.percent ? ` (${multText(preview.percent)})` : ""}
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
                          aria-label={tx.raw("k552")}
                          placeholder={tx.raw("k553")}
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
                    {customMult && workerPct === null && <span className="text-xs text-red-700">{tx.raw("k554")}</span>}
                    <span className="text-xs text-(--ink-soft)">{tx.raw("k555")}</span>
                  </div>
                  {hasSystemWorker && <span className="text-xs text-amber-900">{tx.raw("k556")}</span>}
                  {hasTypedWorker && <span className="text-xs text-amber-900">{tx.raw("k557")}</span>}
                </section>
              )}
              {hasStaff && (
                <section className="flex flex-col gap-2.5 rounded-(--radius) border-2 border-(--brand-navy)/30 bg-(--bg-soft) p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-(--brand-navy) px-2.5 py-0.5 text-xs font-bold text-white">{tx.raw("k558")}</span>
                    <span className="text-sm font-semibold text-(--ink)">{hasSystemStaff ? tx.raw("k559") : tx.raw("k560")}</span>
                  </div>
                  {hasTypedStaff && <span className="text-xs text-(--ink)">{tx.raw("k561")}</span>}
                  {!hasSystemStaff ? null : settings.otRateMode === "flat" ? (
                    <div className="text-xs text-(--ink-soft)">{tx.raw("k562")}</div>
                  ) : (
                    <label className={labelCls}>
                      <span className={labelText}>{tx.raw("k563")}</span>
                      <select className={field} value={rateId} onChange={(e) => setRateId(e.target.value)}>
                        {otRates.map((r) => (
                          <option key={r.id} value={r.id}>{r.label} · {r.percent}%</option>
                        ))}
                      </select>
                      <span className="text-xs text-(--ink-soft)">{tx.raw("k564")}{ceo}{tx.raw("k565")}</span>
                    </label>
                  )}
                </section>
              )}
              {canTypeOtMoney &&
                (otMoney === null ? (
                  <button type="button" className="self-start rounded-full border border-(--line) bg-(--bg) px-4 py-2 text-sm font-medium text-(--app-strong) hover:bg-(--bg-soft)" onClick={() => setOtMoney("")}>{tx.raw("k566")}</button>
                ) : (
                  <div className="flex flex-col gap-2 rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3">
                    <label className="flex flex-wrap items-center gap-2 text-sm text-(--ink)">
                      <span className="font-semibold">{tx.raw("k567")}</span>
                      <input inputMode="decimal" aria-label={tx.raw("k568")} className={`${fieldNoW} w-32 text-right text-base`} value={otMoney} onChange={(e) => setOtMoney(e.target.value)} placeholder="0" autoFocus />
                      <span>{tx.raw("k569")}</span>
                    </label>
                    <span className="text-xs text-(--ink-soft)">{tx.raw("k570")}</span>
                    <button type="button" className="self-start text-xs font-medium text-(--app-strong) hover:underline" onClick={() => setOtMoney(null)}>{tx.raw("k571")}</button>
                  </div>
                ))}
              {manualOt && (
                <div className="rounded-(--radius) border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {preview?.needsManual}{tx.raw("k572")}</div>
              )}
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k573")}</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k574")} maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k575")}<span className="font-normal text-(--ink-soft)">{tx.raw("k576")}</span></span>
                <textarea rows={3} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
              {placeFields}
              <FilePicker role="evidence" files={files} onChange={setFiles} label={tx.raw("k577")} hint={tx.raw("k578")} today={today} />
            </>
          )}

          {/* เบิกค่าใช้จ่าย */}
          {kind === "expense" && (
            <>
              {settings.noReceiptMax !== null && (
                <label className="flex items-start gap-3 rounded-(--radius) border border-(--line) px-3 py-2.5 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={noBill} onChange={(e) => setNoBill(e.target.checked)} />
                  <span>{tx.raw("k579")}<span className="block text-xs text-(--ink-soft)">{tx.raw("k580")}{baht(settings.noReceiptMax)}</span>
                  </span>
                </label>
              )}
              {noBill ? (
                <div className="flex flex-col gap-3 rounded-(--radius) border border-amber-200 bg-amber-50/60 p-3">
                  <div className="text-sm font-semibold text-(--ink)">{tx.raw("k581")}</div>
                  <label className={labelCls}>
                    <span className={labelText}>{tx.raw("k582")}</span>
                    <input className={field} value={nrSeller} onChange={(e) => setNrSeller(e.target.value)} placeholder={tx.raw("k583")} maxLength={120} />
                  </label>
                  <label className={labelCls}>
                    <span className={labelText}>{tx.raw("k584")}<span className="font-normal text-(--ink-soft)">{tx.raw("k585")}</span></span>
                    <input className={field} value={nrAddress} onChange={(e) => setNrAddress(e.target.value)} maxLength={200} />
                  </label>
                  <label className={labelCls}>
                    <span className={labelText}>{tx.raw("k586")}</span>
                    <select className={field} value={nrReason} onChange={(e) => setNrReason(e.target.value)}>
                      {NO_RECEIPT_REASONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <FilePicker role="evidence" files={files} onChange={setFiles} label={tx.raw("k587")} hint={tx.raw("k588")} today={today} />
                  <span className="text-xs text-(--ink-soft)">{tx.raw("k589")}</span>
                </div>
              ) : (
              <FilePicker
                role="receipt"
                files={files}
                onChange={setFiles}
                label={tx.raw("k590")}
                hint={tx.raw("k591")}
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
                <span className={labelText}>{tx.raw("k592")}</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k593")} maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k594")}</span>
                <select className={field} value={category} onChange={(e) => setCategory(e.target.value)} aria-label={tx.raw("k595")}>
                  <option value="">{tx.raw("k596")}</option>
                  {PETTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{labelIn(c, en)}</option>
                  ))}
                </select>
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k597")}</span>
                <input type="date" className={field} value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
              </label>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-(--ink)">{tx.raw("k598")}</span>
                  {properties.length > 1 && (
                    <label className="flex items-center gap-2 text-xs text-(--ink-soft)">
                      <input type="checkbox" className="h-4 w-4" checked={multiHouse} onChange={(e) => setMultiHouse(e.target.checked)} />{tx.raw("k599")}</label>
                  )}
                </div>
                {lines.map((l, i) => (
                  <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
                    {multiHouse && (
                      <select className={`${fieldNoW} w-full sm:w-40`} value={l.propertyId ?? ""} aria-label={tx("k600", { p0: String(i + 1) })} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, propertyId: e.target.value } : x)))}>
                        <option value="">{tx.raw("k601")}</option>
                        {properties.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    )}
                    <input className={`${fieldNoW} min-w-0 flex-1`} placeholder={tx.raw("k602")} value={l.item} aria-label={tx("k603", { p0: String(i + 1) })} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)))} />
                    <input className={`${fieldNoW} w-28 shrink-0 text-right`} inputMode="decimal" placeholder={tx.raw("k604")} value={l.amount} aria-label={tx("k605", { p0: String(i + 1) })} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                    {lines.length > 1 && (
                      <button type="button" aria-label={tx.raw("k606")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-(--radius) border border-(--line) text-(--ink-soft) hover:bg-(--bg-soft)" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="inline-flex items-center gap-1 self-start text-sm font-medium text-(--app-strong) hover:underline" onClick={() => setLines([...lines, { item: "", amount: "" }])}>
                  <Plus className="h-4 w-4" aria-hidden="true" />{tx.raw("k607")}</button>
              </div>
              {placeFields}
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k608")}<span className="font-normal text-(--ink-soft)">{tx.raw("k609")}</span></span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
            </>
          )}

          {/* เบิกเงินไปก่อน */}
          {kind === "cash_advance" && (
            <>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k610")}</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k611")} maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k612")}</span>
                <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k613")}</span>
                <select className={field} value={category} onChange={(e) => setCategory(e.target.value)} aria-label={tx.raw("k614")}>
                  <option value="">{tx.raw("k615")}</option>
                  {PETTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{labelIn(c, en)}</option>
                  ))}
                </select>
              </label>
              {placeFields}
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k616")}</span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
              <Notice>{tx.raw("k617")}<strong>{tx.raw("k618")}{settings.clearDueDays}{tx.raw("k619")}</strong>{tx.raw("k620")}</Notice>
              <FilePicker role="evidence" files={files} onChange={setFiles} label={tx.raw("k621")} hint={tx.raw("k622")} today={today} />
            </>
          )}

          {/* เบิกล่วงหน้า */}
          {kind === "advance" && (
            <>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k623")}</span>
                <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k624")}</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k625")} maxLength={160} />
              </label>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k626")}<span className="font-normal text-(--ink-soft)">{tx.raw("k627")}</span></span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} />
              </label>
              <FilePicker role="evidence" files={files} onChange={setFiles} label={tx.raw("k628")} today={today} />
            </>
          )}

          {/* ช่าง/ร้านภายนอก */}
          {kind === "contractor" && (
            <>
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k629")}</span>
                <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx.raw("k630")} maxLength={160} />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className={labelCls}>
                  <span className={labelText}>{tx.raw("k631")}</span>
                  <input type="date" className={field} value={workDate} max={today} onChange={(e) => setWorkDate(e.target.value)} />
                </label>
                <label className={labelCls}>
                  <span className={labelText}>{tx.raw("k632")}</span>
                  <input inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex h-11 items-center gap-2 rounded-(--radius) border border-(--line) px-3 text-sm">
                  <input type="checkbox" checked={vatOn} onChange={(e) => setVatOn(e.target.checked)} className="h-4 w-4" />{tx.raw("k633")}{settings.vatPercent}%)
                </label>
                <label className={labelCls}>
                  <span className="sr-only">{tx.raw("k634")}</span>
                  <select className={field} value={whtPercent} onChange={(e) => setWhtPercent(Number(e.target.value))} aria-label={tx.raw("k635")}>
                    {[...new Set([...settings.whtRates, whtPercent])].sort((a, b) => a - b).map((w) => (
                      <option key={w} value={w}>{w === 0 ? tx.raw("k636") : tx("k637", { p0: String(w) })}</option>
                    ))}
                  </select>
                </label>
              </div>
              {settings.whtBorneAllowed && whtPercent > 0 && (
                <label className={`flex items-start gap-2 rounded-(--radius) border px-3 py-2.5 text-sm ${whtBorne ? "border-amber-300 bg-amber-50" : "border-(--line)"}`}>
                  <input type="checkbox" checked={whtBorneTick} onChange={(e) => setWhtBorne(e.target.checked)} className="mt-0.5 h-4 w-4" />
                  <span>
                    <span className="font-semibold text-(--ink)">{tx.raw("k638")}{whtPercent}%</span>
                    <span className="block text-xs text-(--ink-soft)">{tx.raw("k639")}{ceoText("CEO", ceo)}{tx.raw("k640")}</span>
                  </span>
                </label>
              )}
              {placeFields}
              <label className={labelCls}>
                <span className={labelText}>{tx.raw("k641")}</span>
                <textarea rows={2} className={`${field} h-auto py-2`} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={whtBorne ? tx.raw("k642") : undefined} />
              </label>
              <FilePicker role="evidence" files={files} onChange={setFiles} label={tx.raw("k643")} hint={tx.raw("k644")} today={today} />
            </>
          )}
        </div>

        {/* ───────── สรุป ───────── */}
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 lg:sticky lg:top-4">
          <div className="flex flex-col gap-2.5 rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-(--ink)">{tx.raw("k645")}</span>
              {checking && <Loader2 className="h-4 w-4 animate-spin text-(--ink-soft)" aria-label={tx.raw("k646")} />}
            </div>
            {kind === "ot" && (
              <>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-(--ink-soft)">{tx.raw("k647")}</span>
                  <span className="text-(--ink)">{otMinutes ? `${otStart}–${otEnd} · ${hoursText(otMinutes, en)}` : "—"}</span>
                </div>
                {groupCount > 0 ? (
                  <div className="flex flex-col gap-1.5 border-t border-(--line) pt-2">
                    <span className="text-xs font-semibold text-(--ink)">{tx.raw("k648")}{groupCount}{tx.raw("k649")}{groupCount > 1 ? tx.raw("k650") : ""}</span>
                    {[...(effectiveBeneficiary ? [effectiveBeneficiary] : []), ...extraIds].map((id, i) => {
                      const pv = i === 0 && id === effectiveBeneficiary ? preview : extraPreviews[id];
                      const who = people.find((x) => x.userId === id);
                      const bad = pv && pv.blocks.length > 0;
                      const noSalary = pv?.baseKind === "manual";
                      return (
                        <div key={id} className="flex items-baseline justify-between gap-2 text-sm">
                          <span className={`min-w-0 truncate ${bad ? "text-red-700" : "text-(--ink)"}`}>{who?.name ?? ""}</span>
                          <span className={`shrink-0 tabular-nums ${noSalary && !bad ? "text-amber-700" : "text-(--ink)"}`}>
                            {!pv ? "…" : bad ? tx.raw("k651") : noSalary ? tx.raw("k652") : pv.payHidden ? tx.raw("k653") : baht(pv.amount ?? 0)}
                          </span>
                        </div>
                      );
                    })}
                    {pendingList.map((n) => (
                      <div key={`p-${n}`} className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate text-(--ink)">{n}</span>
                        {typedOtMoney !== null ? <span className="shrink-0 tabular-nums text-(--ink)">{baht(typedOtMoney)}</span> : <span className="shrink-0 text-amber-700">{tx.raw("k654")}</span>}
                      </div>
                    ))}
                    <span className="text-[11px] text-(--ink-soft)">{tx.raw("k655")}{ceo}{tx.raw("k656")}</span>
                  </div>
                ) : (
                <>
                {preview?.formula && typedOtMoney === null && <div className="rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-xs text-(--ink-soft)">{preview.formula}</div>}
                {typedOtMoney !== null ? (
                  <MoneyRow strong label={tx.raw("k657")} value={typedOtMoney} hint={tx.raw("k658")} />
                ) : person && preview?.payHidden ? (
                  <div className="border-t border-(--line) pt-2 text-sm text-(--ink-soft)">{tx.raw("k659")}{preview.rateLabel ?? `${preview.percent ?? ""}%`}{tx.raw("k660")}{ceo}{tx.raw("k661")}</div>
                ) : person && manualOt ? (
                  <div className="flex items-center justify-between border-t border-(--line) pt-2 text-sm">
                    <span className="font-semibold text-(--ink)">{tx.raw("k662")}</span>
                    <span className="text-amber-700">{tx.raw("k663")}</span>
                  </div>
                ) : person ? (
                  <MoneyRow strong label={tx.raw("k664")} value={Number.isFinite(otAmount ?? NaN) ? (otAmount as number) : 0} hint={person.isWorker ? tx.raw("k665") : preview?.rateLabel ?? undefined} />
                ) : (
                  <div className="border-t border-(--line) pt-2 text-sm text-(--ink-soft)">{tx.raw("k666")}</div>
                )}
                </>
                )}
              </>
            )}
            {kind === "expense" && (
              <>
                {lines.filter((l) => l.item || l.amount).map((l, i) => (
                  <MoneyRow key={i} label={l.item || tx("k667", { p0: String(i + 1) })} value={Number.isFinite(parseMoney(l.amount)) ? parseMoney(l.amount) : 0} />
                ))}
                <MoneyRow strong label={tx.raw("k668")} value={linesTotal} />
                {mismatch && <Notice tone="warn">{mismatch}</Notice>}
              </>
            )}
            {(kind === "cash_advance" || kind === "advance") && <MoneyRow strong label={kind === "advance" ? tx.raw("k669") : tx.raw("k670")} value={Number.isFinite(parseMoney(amount)) ? parseMoney(amount) : 0} />}
            {kind === "advance" && advanceRound && !person?.isWorker && (
              <div className="rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-xs font-medium text-(--ink)">{advanceRound}</div>
            )}
            {kind === "advance" && preview && (
              <div className="rounded-(--radius) bg-(--bg-soft) px-2.5 py-2 text-xs text-(--ink-soft)">
                {preview.cap === null ? tx("k671", { p0: String(preview.capLabel ? ` · ${preview.capLabel}` : "") }) : tx("k673", { p0: String(preview.capLabel ?? tx.raw("k672")), p1: String(baht(preview.cap)), p2: String(baht(preview.capUsed)), p3: String(baht(Math.max(0, preview.cap - preview.capUsed))) })}
                {preview.countMax !== null && <div>{tx.raw("k674")}{preview.countUsed}{tx.raw("k675")}{preview.countMax}{tx.raw("k676")}</div>}
              </div>
            )}
            {kind === "contractor" && borne && (
              <>
                <MoneyRow label={tx.raw("k677")} value={borne.paidBase} />
                {borne.vat > 0 && <MoneyRow label={`VAT ${borne.vatPercent}%`} value={borne.vat} />}
                <MoneyRow strong label={tx.raw("k678")} value={borne.paid} />
                <MoneyRow label={tx("k679", { p0: String(borne.whtPercent) })} hint={tx("k680", { p0: String(baht(borne.paidBase)), p1: String(borne.whtPercent), p2: String(100 - borne.whtPercent), p3: String(baht(borne.income)) })} value={borne.tax} />
                <MoneyRow label={tx.raw("k681")} value={borne.cost} />
              </>
            )}
            {kind === "contractor" && breakdown && !borne && (
              <>
                <MoneyRow label={tx.raw("k682")} value={breakdown.base} />
                {breakdown.vat > 0 && <MoneyRow label={`VAT ${breakdown.vatPercent}%`} value={breakdown.vat} />}
                <MoneyRow label={tx.raw("k683")} value={breakdown.gross} />
                {breakdown.wht > 0 && <MoneyRow label={tx("k684", { p0: String(breakdown.whtPercent) })} hint={tx.raw("k685")} value={breakdown.wht} minus />}
                <MoneyRow strong label={tx.raw("k686")} value={breakdown.net} />
              </>
            )}
          </div>

          {preview?.limit && (
            <div className={`rounded-(--radius-lg) border p-4 text-sm ${preview.limit.auto ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
              <div className="text-xs text-(--ink-soft)">{tx.raw("k687")}{onBehalf && person ? ` ${person.name}` : tx.raw("k688")} · {preview.limit.name}</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-(--ink)">{tx.raw("k689")}{baht(preview.limit.left)}</div>
              <div className="text-xs text-(--ink-soft)">{tx.raw("k690")}{baht(preview.limit.perWeek)}{tx.raw("k691")}{baht(preview.limit.perRequest)}</div>
              <div className={`mt-2 font-semibold ${preview.limit.auto ? "text-emerald-800" : "text-amber-900"}`}>
                {preview.limit.auto ? tx.raw("k692") : (preview.limit.reason ?? tx.raw("k693"))}
              </div>
            </div>
          )}

          {preview?.approverLevel && !preview.limit?.auto && (
            <div className="rounded-(--radius-lg) border border-(--line) bg-(--bg) p-4 text-sm">
              <div className="font-bold text-(--ink)">{tx.raw("k694")}</div>
              <div className="mt-1 text-(--ink-soft)">
                {preview.approverLevel === "ceo" ? ceo : "HR"}
                {preview.approverNames.length > 0 ? ` · ${preview.approverNames.join(", ")}` : ""}
              </div>
              {preview.needCeo && (
                <div className="mt-1 text-(--ink-soft)">{tx.raw("k695")}{ceo}{preview.ceoNames.length > 0 ? ` · ${preview.ceoNames.join(", ")}` : ""}
                  <span className="block text-xs">{tx.raw("k696")}</span>
                </div>
              )}
              {kind === "ot" && <div className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k697")}</div>}
            </div>
          )}

          {blocks.map((b, i) => (
            <Notice key={`b${i}`} tone="danger">{errorText(b)}</Notice>
          ))}
          {[...(preview?.warns ?? []), ...extraWarns].map((w, i) => (
            <Notice key={`w${i}`} tone="warn">{errorText(w)}</Notice>
          ))}
          {error && <Notice tone="danger">{errorText(error)}</Notice>}

          <button
            type="button"
            onClick={submit}
            disabled={saving || badMult || blocks.length > 0 || fileBlock || (groupCount > 0 && extraChecking) || total <= 0 && kind !== "ot"}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-(--radius) bg-(--app) px-4 text-base font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {editId ? tx("k698", { p0: String(total > 0 ? ` ${baht(total)}` : "") }) : kind === "ot" ? (groupCount > 0 ? tx("k699", { p0: String(groupCount) }) : tx.raw("k700")) : preview?.limit?.auto ? tx("k701", { p0: String(baht(total)) }) : tx("k702", { p0: String(total > 0 ? ` ${baht(total)}` : "") })}
          </button>
          <p className="text-center text-xs text-(--ink-soft)">
            {thaiDate(workDate, en)}{tx.raw("k703")}</p>
        </aside>
      </div>
    </div>
  );
}

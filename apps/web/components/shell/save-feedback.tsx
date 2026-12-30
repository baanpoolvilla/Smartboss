"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { useShellTx } from "@/lib/area-tx/shell";
import type { AreaTx } from "@/lib/area-tx/core";

/**
 * เด้งข้อความ "บันทึกสำเร็จ" ทุกครั้งที่กดส่งฟอร์มที่ยิง server action — ทั้งระบบ
 *
 * เดิมกดบันทึกแล้วหน้าจอแค่รีเฟรชเงียบ ๆ ผู้ใช้ไม่รู้ว่าบันทึกไปแล้วหรือยัง
 * ("ตอนนี้ไม่รู้เลยว่าบันทึกแล้วหรือยัง") ฟอร์มมีเป็นร้อยจุดกระจายทุกโมดูล
 * จึงทำที่เดียวตรงนี้แทนการไล่แก้ทีละฟอร์ม
 *
 * วิธีรู้ว่า "สำเร็จจริง" ไม่ใช่เดา:
 *   1. ฟังการ submit ของฟอร์ม (capture) → จำไว้ว่าเพิ่งกดปุ่มอะไร
 *   2. ครอบ fetch — คำขอ server action ของ Next มี header `next-action` เสมอ
 *      และถ้า action โยน error ฝั่งเซิร์ฟเวอร์ Next ตอบ 500
 *      (next/dist/server/app-render/action-handler.js) ⇒ res.ok = สำเร็จจริง
 *      ยกเว้น action ที่จบด้วย redirect() ตอบ 303 + x-action-redirect ก็นับเป็นสำเร็จ
 *   เงื่อนไขต้องครบทั้งสองข้อ — action ที่ถูกเรียกจากโค้ดเฉย ๆ (ไม่ได้มาจากการกดฟอร์ม)
 *   และคำขอ fetch อื่นทั้งหมดไม่ถูกแตะ ส่งผ่านตรง ๆ ไม่อ่าน body
 *
 * ปิดเฉพาะฟอร์ม: data-save-toast="off" — ใช้กับฟอร์ม useActionState ที่ action คืน
 * { error } แบบไม่โยน (ตอบ 200 ทั้งที่ไม่สำเร็จ) และแสดงผลในหน้าของตัวเองอยู่แล้ว
 * เปลี่ยนข้อความ: data-save-toast="ข้อความ" บนปุ่มหรือฟอร์ม
 */

/** submit กับการยิง action เกิดติดกันแทบทันที — เผื่อไว้สำหรับเครื่องช้า */
const SUBMIT_TO_ACTION_MS = 3000;
const MAX_LABEL_LENGTH = 30;
const FALLBACK_LABEL = "บันทึกสำเร็จ";

let pending: { at: number; label: string; form: HTMLFormElement } | null = null;

/**
 * ฟอร์มที่กดส่งไปแล้วและยังรอผลอยู่ — กดซ้ำระหว่างนี้ถูกทิ้ง
 *
 * เดิมกดบันทึกสองทีติดกัน (มือถือเน็ตช้า กดแล้วไม่เห็นอะไรเปลี่ยนเลยกดอีก) ได้ข้อมูล
 * สองชุดเหมือนกันเป๊ะ — ใบงานซ้ำ แผน PM ซ้ำ ฯลฯ กันที่เดียวตรงนี้ครอบทุกฟอร์ม
 * ปลดล็อกเมื่อเซิร์ฟเวอร์ตอบ หรือครบ INFLIGHT_MAX_MS กันล็อกค้างถ้าจับคู่คำขอไม่ได้
 */
const inflight = new WeakMap<HTMLFormElement, number>();
const INFLIGHT_MAX_MS = 20_000;

function submitterLabel(tx: AreaTx, form: HTMLFormElement, submitter: HTMLElement | null): string | null {
  const override = submitter?.dataset.saveToast ?? form.dataset.saveToast;
  if (override === "off") return null;
  if (override) return override;

  const text = (submitter?.getAttribute("aria-label") || submitter?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text.length > MAX_LABEL_LENGTH) return FALLBACK_LABEL;
  return /(สำเร็จ|แล้ว)$/.test(text) ? text : tx("k122", { p0: String(text) });
}

/** ฟอร์มที่ส่งไป URL ปกติ (เช่นฟอร์มค้นหา method=GET) เป็นการเปลี่ยนหน้า ไม่ใช่การบันทึก */
function targetsServerAction(form: HTMLFormElement, submitter: HTMLElement | null): boolean {
  const target = submitter?.getAttribute("formaction") ?? form.getAttribute("action");
  if (target && !target.startsWith("javascript:")) return false;
  return (form.getAttribute("method") ?? "").toLowerCase() !== "get";
}

function isServerActionRequest(init: RequestInit | undefined): boolean {
  const headers = init?.headers;
  if (!headers) return false;
  if (headers instanceof Headers) return headers.has("next-action");
  if (Array.isArray(headers)) return headers.some(([key]) => key.toLowerCase() === "next-action");
  return Object.keys(headers).some((key) => key.toLowerCase() === "next-action");
}

export function SaveFeedback() {
  const tx = useShellTx();
  useEffect(() => {
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
      if (!targetsServerAction(form, submitter)) return;
      const label = submitterLabel(tx, form, submitter);
      // ฟอร์มที่ปิดข้อความไว้ (useActionState จัดการเอง) ไม่ล็อก — จับคู่คำขอกับฟอร์มไม่ได้
      if (label === null) {
        pending = null;
        return;
      }
      // ล็อกเฉพาะฟอร์มที่ผูก server action จริง — ฟอร์มจาก server component มีช่องซ่อน
      // $ACTION_ID_..., ฟอร์มใน client component React ใส่ action="javascript:..." ให้
      // ฟอร์มที่จัดการเองฝั่งเครื่อง เช่นช่องพิมพ์แชท ต้องกดส่งติดกันได้
      const actionAttr = submitter?.getAttribute("formaction") ?? form.getAttribute("action") ?? "";
      const isActionForm =
        actionAttr.startsWith("javascript:") || form.querySelector('input[name^="$ACTION_"]') !== null;
      if (!isActionForm) {
        pending = { at: Date.now(), label, form };
        return;
      }
      const since = inflight.get(form);
      if (since !== undefined && Date.now() - since < INFLIGHT_MAX_MS) {
        // capture บน document มาก่อน listener ของ React ที่ root — หยุดตรงนี้ action ไม่ถูกยิง
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const at = Date.now();
      inflight.set(form, at);
      pending = { at, label, form };
      // ฟอร์มที่จัดการเองฝั่งเครื่อง (onSubmit + preventDefault) ไม่ยิง action — ไม่มีคำขอมาปลดล็อก
      // ถ้าไม่มีใครรับคำขอภายในเวลาที่จับคู่ได้ ปลดทันที ไม่ให้ค้าง 20 วินาที
      window.setTimeout(() => {
        if (pending?.form === form && pending.at === at) {
          pending = null;
          if (inflight.get(form) === at) inflight.delete(form);
        }
      }, SUBMIT_TO_ACTION_MS);
    };

    const original = window.fetch;
    const wrapped: typeof window.fetch = async (input, init) => {
      const claim =
        pending !== null && Date.now() - pending.at < SUBMIT_TO_ACTION_MS && isServerActionRequest(init)
          ? pending
          : null;
      if (claim === null) return original(input, init);
      pending = null;

      const id = toast.loading(tx.raw("k123"));
      try {
        const res = await original(input, init);
        // action ที่จบด้วย redirect() (เช่น สร้างใบงานแล้วเด้งไปหน้าใบงาน) Next ตอบ 303 +
        // header x-action-redirect ไม่ใช่ 200 — บันทึกสำเร็จแล้วจริง เดิมนับเป็น !res.ok
        // เลยขึ้น "บันทึกไม่สำเร็จ" ทั้งที่ข้อมูลเข้าแล้ว
        const redirected = res.status === 303 || res.headers.has("x-action-redirect");
        // เด้งกลับเพราะรายการถูกแก้ระหว่างกรอก (PR/PO) — ไม่ได้บันทึกอะไร ห้ามขึ้นว่าสำเร็จ
        if (res.headers.get("x-action-redirect")?.includes("stale=items"))
          toast.error(tx.raw("k124"), { id, description: tx.label("รายการเพิ่งถูกแก้ กรุณาตรวจรายการแล้วกรอกราคาใหม่"), duration: 10_000 });
        else if (res.ok || redirected) toast.success(tx.label(claim.label), { id });
        else toast.error(tx.raw("k124"), { id, description: tx.raw("k125") });
        return res;
      } catch (error) {
        toast.error(tx.raw("k124"), { id, description: tx.raw("k126") });
        throw error;
      } finally {
        inflight.delete(claim.form);
      }
    };

    document.addEventListener("submit", onSubmit, true);
    window.fetch = wrapped;
    return () => {
      document.removeEventListener("submit", onSubmit, true);
      if (window.fetch === wrapped) window.fetch = original;
    };
  }, []);

  return null;
}

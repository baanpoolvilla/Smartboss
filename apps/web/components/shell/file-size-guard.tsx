"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { FORM_UPLOAD_MAX_BYTES, MB, firstTooLarge, formatBytes, totalTooLargeMessage } from "@/lib/file-limits";
import { compressImage, shouldCompress } from "@/lib/image-compress";
import { useShellTx } from "@/lib/area-tx/shell";

/**
 * ตัวกันไฟล์ใหญ่เกินของ "ฟอร์มที่ส่งไฟล์ไปกับการกดบันทึก" ทุกหน้าในที่เดียว (งานซ่อม, ใบสั่งซื้อ,
 * ค่าใช้จ่าย, รูปทรัพย์สิน/บ้าน, ลิงก์อัปโหลดภายนอก ฯลฯ) — วางครั้งเดียวที่ Shell (+ หน้าอัปโหลดสาธารณะ)
 *
 * เดิมฟอร์มพวกนี้ไม่เช็คเลย เลือกรูปจากกล้องมือถือหลายรูปรวมเกิน 25MB แล้วกดบันทึก = คำขอถูกปฏิเสธ
 * ขึ้นหน้า error ของเว็บเฉย ๆ ไม่รู้ว่าผิดอะไร · ตอนนี้:
 *  - ตอนเลือกไฟล์: ไฟล์ไหนเกิน → เตือน (ขนาดจริง + เพดาน) แล้วล้างช่องนั้น ให้เลือกใหม่
 *  - ตอนกดบันทึก: ไฟล์ทุกช่องในฟอร์มรวมกันเกิน → เตือนและไม่ส่ง
 *
 * ครอบเฉพาะ <input type="file" name=…> ในฟอร์ม (ส่งไปกับฟอร์มจริง) — ช่องที่หน้าเว็บอัปโหลดเองด้วยโค้ด
 * (แชท, รายงาน, ไฟล์บริษัท) ไม่มี name และเช็คขนาดของตัวเองแล้ว (ข้อความรูปแบบเดียวกัน lib/file-limits.ts)
 * ข้ามได้ด้วย data-file-guard="off" (เช่น รูปโปรไฟล์ที่ย่อรูปก่อนส่ง) · ปรับเพดานต่อช่อง/ฟอร์มด้วย data-max-mb
 */
function limitOf(el: Element | null, fallback: number): number {
  const mb = Number(el?.getAttribute("data-max-mb"));
  return Number.isFinite(mb) && mb > 0 ? mb * MB : fallback;
}

function guarded(input: HTMLInputElement): boolean {
  return input.type === "file" && Boolean(input.name) && Boolean(input.form) && !input.closest('[data-file-guard="off"]');
}

export function FileSizeGuard() {
  const tx = useShellTx();
  useEffect(() => {
    // ช่องที่ย่อรูปเสร็จแล้วและกำลังส่ง change ซ้ำ — ไม่ย่ออีกรอบ
    const compressedInputs = new WeakSet<HTMLInputElement>();
    // capture: ทำงานก่อนตัวจัดการของ React — ล้างช่องก่อนหน้าเว็บจะไปทำพรีวิวรูปที่ใช้ไม่ได้
    function onChange(e: Event) {
      const input = e.target;
      if (!(input instanceof HTMLInputElement) || !guarded(input) || !input.files?.length) return;
      // รูปใหญ่ → ย่อให้เองก่อน (ผู้ใช้ 6/12/2569) แล้วส่ง change ใหม่ให้หน้าเว็บทำพรีวิว/เช็กขนาดต่อด้วยไฟล์ที่ย่อแล้ว
      // เหตุการณ์เดิมถูกกั้นไว้ก่อนถึงตัวจัดการของหน้านั้น จึงไม่เห็นไฟล์ใหญ่ ๆ เลย
      if (!compressedInputs.has(input) && Array.from(input.files).some(shouldCompress)) {
        e.stopImmediatePropagation();
        const original = Array.from(input.files);
        const tid = toast.loading(tx.raw("k105"));
        void Promise.all(original.map(compressImage)).then((out) => {
          const before = original.reduce((n, f) => n + f.size, 0);
          const after = out.reduce((n, f) => n + f.size, 0);
          try {
            const dt = new DataTransfer();
            out.forEach((f) => dt.items.add(f));
            input.files = dt.files;
          } catch {
            // ตั้งไฟล์กลับไม่ได้ (เบราว์เซอร์เก่า) — ปล่อยไฟล์เดิม ให้ตัวเช็กขนาดทำงานตามปกติ
          }
          toast.dismiss(tid);
          if (after < before) toast.success(tx("k106", { p0: String(formatBytes(before)), p1: String(formatBytes(after)) }));
          compressedInputs.add(input);
          input.dispatchEvent(new Event("change", { bubbles: true }));
          compressedInputs.delete(input);
        });
        return;
      }
      const max = limitOf(input, limitOf(input.form, FORM_UPLOAD_MAX_BYTES));
      const message = firstTooLarge(Array.from(input.files), max);
      if (!message) return;
      toast.error(message, { duration: 8000 });
      input.value = "";
    }

    function onSubmit(e: Event) {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const inputs = Array.from(form.querySelectorAll<HTMLInputElement>('input[type="file"]')).filter(guarded);
      if (inputs.length === 0) return;
      const files = inputs.flatMap((i) => Array.from(i.files ?? []));
      const maxEach = limitOf(form, FORM_UPLOAD_MAX_BYTES);
      const total = files.reduce((n, f) => n + f.size, 0);
      const message = firstTooLarge(files, maxEach) ?? (total > FORM_UPLOAD_MAX_BYTES ? totalTooLargeMessage(total, FORM_UPLOAD_MAX_BYTES) : null);
      if (!message) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toast.error(message, { duration: 10000 });
    }

    document.addEventListener("change", onChange, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  return null;
}

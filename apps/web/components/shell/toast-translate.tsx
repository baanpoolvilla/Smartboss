"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { errorText, loadErrorText } from "@/lib/error-text";

/**
 * ข้อความเด้ง (toast) ส่วนใหญ่แสดง error ที่เซิร์ฟเวอร์ส่งมาเป็นภาษาไทย — แปลที่จุดเดียวตอนแสดง (TOR แถว 95)
 * ภาษาไทย: errorText คืนข้อความเดิม ไม่มีอะไรเปลี่ยน
 */
const KINDS = ["success", "error", "info", "warning", "message"] as const;
let patched = false;

function patchToast() {
  if (patched) return;
  patched = true;
  const target = toast as unknown as Record<(typeof KINDS)[number], (message: unknown, options?: { description?: unknown }) => unknown>;
  for (const kind of KINDS) {
    const original = target[kind];
    target[kind] = (message, options) =>
      original(
        typeof message === "string" ? errorText(message) : message,
        typeof options?.description === "string" ? { ...options, description: errorText(options.description) } : options,
      );
  }
}

export function ToastTranslate() {
  useEffect(() => {
    if (document.documentElement.lang !== "en") return;
    patchToast();
    void loadErrorText();
  }, []);
  return null;
}

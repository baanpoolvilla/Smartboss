"use client";

import { useLocale } from "next-intl";
import { useShellOptional } from "@/components/shell/shell-context";
import { tr, type WorkerLang, type WorkerTextKey } from "../i18n";

/**
 * ข้อความบนหน้าจอทั่วไป (เช่นช่องเขียนรีพอต) ตามภาษาของคนงาน · ผู้ใช้อื่น/นอก shell = ตามภาษาที่เลือกบนเว็บ (ปิด I18N = ไทย)
 * ข้อความไทยในตาราง (i18n.ts) ตรงกับของเดิมทุกตัว พนักงานทั่วไปจึงเห็นเหมือนเดิมเป๊ะ
 */
export function useWorkerUi(): { lang: WorkerLang; t: (key: WorkerTextKey, vars?: Record<string, string | number>) => string } {
  const locale = useLocale() === "en" ? "en" : "th";
  const lang = useShellOptional()?.user.workerLang ?? locale;
  return { lang, t: (key, vars) => tr(lang, key, vars) };
}

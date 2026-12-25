"use client";

import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { loadTranslator, type Translate } from "./translate";

const same: Translate = (text) => text;

/** ตัวแปลข้อความสอนใช้งานฝั่ง client · null = ภาษาอังกฤษแต่พจนานุกรมยังโหลดไม่เสร็จ (อย่าเพิ่งแสดง จะได้ไม่วาบเป็นไทย) */
export function useOnboardingTranslate(): Translate | null {
  const en = useLocale() === "en";
  const [loaded, setLoaded] = useState<Translate | null>(null);
  useEffect(() => {
    if (!en) return;
    let live = true;
    // โหลดไม่ได้ (เน็ตหลุด) = แสดงไทยต่อไป ดีกว่าไม่มีตัวนำสอนเลย
    loadTranslator().then(
      (tr) => live && setLoaded(() => tr),
      () => live && setLoaded(() => same),
    );
    return () => {
      live = false;
    };
  }, [en]);
  return en ? loaded : same;
}

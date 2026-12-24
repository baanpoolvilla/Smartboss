"use client";

import { useEffect, useState } from "react";
import { mFetch } from "./m-fetch";

/** แท็บที่ซ่อนได้ — ซ่อนเมื่อเซิร์ฟเวอร์ตอบชัดว่าไม่มีสิทธิ์เท่านั้น (โหลดไม่ได้ = โชว์ไว้ แต่ละเส้นตรวจสิทธิ์เองอยู่แล้ว) */
export function useMiniTabs() {
  const [tabs, setTabs] = useState({ work: true, requests: true });
  useEffect(() => {
    void mFetch<{ work?: boolean; requests?: boolean }>("/api/m/access")
      .then((d) => setTabs({ work: d.work !== false, requests: d.requests !== false }))
      .catch(() => undefined);
  }, []);
  return tabs;
}

"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Gift } from "lucide-react";

const KEY = "sb-trial-later";
const EVENT = "sb-trial-later";
const read = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};
const listen = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
};

/** "ไว้ทีหลัง" = พับเหลือแถบเล็กในเครื่องนี้ ไปจนถึงวันสุดท้าย · วันสุดท้ายไม่มีปุ่มนี้ */
export function TrialLater({ title, children }: { title: string; children: React.ReactNode }) {
  const later = useSyncExternalStore(listen, read, () => "") === "1";
  const set = (v: "1" | "") => {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* เก็บไม่ได้ก็แค่ไม่พับ */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  if (later) {
    return (
      <Link href="/billing" data-testid="home-trial-small" className="mx-auto mb-6 flex min-h-9 w-fit items-center gap-2 rounded-full bg-(--bg-soft) px-4 py-1.5 text-sm text-(--ink)">
        <Gift className="h-4 w-4 text-(--brand-navy)" aria-hidden /> {title} <span className="font-semibold text-(--brand-navy)">ดูราคา</span>
      </Link>
    );
  }
  return (
    <div>
      {children}
      <button type="button" onClick={() => set("1")} data-testid="home-trial-later" className="mx-auto -mt-4 mb-4 block min-h-11 cursor-pointer px-4 text-sm text-(--ink-soft) hover:underline">
        ไว้ทีหลัง
      </button>
    </div>
  );
}

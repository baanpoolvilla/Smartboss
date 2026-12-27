"use client";

import { useCallback, useMemo, useSyncExternalStore, type SetStateAction } from "react";

/**
 * ตัวกรองของปฏิทินทีม — จำไว้ตลอดที่เปิดแท็บ (sessionStorage)
 * ปฏิทินถูกสร้างใหม่ทุกครั้งที่เปลี่ยนเดือน (key={month}) เก็บใน state เฉย ๆ ตัวกรองจะหายหมด
 * (27/12/2569 ผู้ใช้: "กดตัวกรองแล้วเลื่อนเดือน ตัวกรองหายหมด ต้องมากรองใหม่")
 */
type Filters = { hidden: string[]; hiddenTypes: string[]; showOt: boolean; open: boolean };
const DEFAULT: Filters = { hidden: [], hiddenTypes: [], showOt: true, open: false };

const listeners = new Set<() => void>();
/** สำรองเมื่อเบราว์เซอร์ไม่ให้ใช้ sessionStorage */
const memory = new Map<string, string>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function read(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? memory.get(key) ?? "";
  } catch {
    return memory.get(key) ?? "";
  }
}

function parse(raw: string): Filters {
  try {
    return raw ? { ...DEFAULT, ...(JSON.parse(raw) as Partial<Filters>) } : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

const next = <T,>(action: SetStateAction<T>, current: T): T => (typeof action === "function" ? (action as (v: T) => T)(current) : action);

export function useCalendarFilters(owner: string) {
  const key = `sb-team-calendar:${owner}`;
  const raw = useSyncExternalStore(subscribe, () => read(key), () => "");
  const value = useMemo(() => parse(raw), [raw]);
  const hidden = useMemo(() => new Set(value.hidden), [value]);
  const hiddenTypes = useMemo(() => new Set(value.hiddenTypes), [value]);

  const patch = useCallback(
    (change: (current: Filters) => Partial<Filters>) => {
      const current = parse(read(key));
      const text = JSON.stringify({ ...current, ...change(current) });
      memory.set(key, text);
      try {
        sessionStorage.setItem(key, text);
      } catch {
        /* โหมดที่ห้ามเก็บ — ใช้ค่าในหน่วยความจำ */
      }
      listeners.forEach((l) => l());
    },
    [key],
  );

  return {
    hidden,
    setHidden: (a: SetStateAction<Set<string>>) => patch((c) => ({ hidden: [...next(a, new Set(c.hidden))] })),
    hiddenTypes,
    setHiddenTypes: (a: SetStateAction<Set<string>>) => patch((c) => ({ hiddenTypes: [...next(a, new Set(c.hiddenTypes))] })),
    showOt: value.showOt,
    setShowOt: (a: SetStateAction<boolean>) => patch((c) => ({ showOt: next(a, c.showOt) })),
    peopleOpen: value.open,
    setPeopleOpen: (a: SetStateAction<boolean>) => patch((c) => ({ open: next(a, c.open) })),
  };
}

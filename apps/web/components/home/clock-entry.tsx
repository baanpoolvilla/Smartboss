"use client";

import Link from "next/link";
import { ChevronRight, Clock } from "lucide-react";

import { useShellTx } from "@/lib/area-tx/shell";
import { useClockState } from "./clock-tile";

/**
 * แถบ "ลงเวลา" บนหน้าแรก — ทางเข้าไป /hr/clock (กดลงเวลาจริงที่หน้านั้น แตะพลาดตรงนี้ไม่ลงเวลา)
 * ขึ้นเฉพาะคนที่ต้องลงเวลา (กติกาเดิมใน clock-tile.tsx: อยู่ในทะเบียนพนักงานและผูกกะ)
 * ยังไม่รู้/ถามไม่สำเร็จ = ไม่โชว์
 */
export function ClockEntry({ userId }: { userId: string }) {
  const tx = useShellTx();
  const state = useClockState(userId);
  if (state.kind !== "in" && state.kind !== "out" && state.kind !== "done") return null;

  const label = state.kind === "in" ? tx.raw("k1") : state.kind === "out" ? tx.raw("k3") : tx.raw("k5");
  const sub =
    state.kind === "in"
      ? tx.raw("k2")
      : state.kind === "out"
        ? tx("k4", { p0: String(state.since) })
        : state.since
          ? `${state.since}–${state.at}`
          : tx("k6", { p0: String(state.at) });

  return (
    <Link
      prefetch={false}
      href="/hr/clock"
      data-testid="home-clock"
      className="mx-auto mb-6 flex min-h-14 max-w-md items-center gap-3 rounded-2xl bg-(--brand-navy) px-4 py-3 text-white"
    >
      <Clock className="h-6 w-6 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{label}</span>
        <span className="block text-xs text-white/80 tabular-nums">{sub}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
    </Link>
  );
}

"use client";

import { useRouter } from "next/navigation";

/** เลือกจากรายการแล้วไปหน้านั้นเลย ไม่ต้องกดปุ่มดู */
export function LogPicker({ label, value, options, className }: { label: string; value: string; options: { href: string; value: string; text: string }[]; className: string }) {
  const router = useRouter();
  return (
    <select aria-label={label} value={value} onChange={(e) => router.push(options.find((o) => o.value === e.target.value)!.href)} className={className}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.text}</option>
      ))}
    </select>
  );
}

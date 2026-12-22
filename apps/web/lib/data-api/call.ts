import "server-only";
import { cache } from "react";

import { encode } from "./codec";
import { readData } from "./read";
import type { Calls } from "./calls";
import type { authCalls } from "./more-calls";

type Tail<T extends unknown[]> = T extends [unknown, ...infer R] ? R : never;

/**
 * เรียกฟังก์ชันอ่านข้อมูลทีละตัวผ่าน API กลาง (ดู calls.ts) — ใช้ในหน้าเว็บแทนการเรียกฐานข้อมูลตรง
 * สวิตช์ปิด = เรียกฟังก์ชันเดียวกันตรง ๆ ผลเหมือนกัน
 */
export function callData<K extends keyof Calls>(name: K, ...args: Tail<Parameters<Calls[K]>>): Promise<Awaited<ReturnType<Calls[K]>>> {
  return readData(`call.${name}` as never, { args: encode(args) }) as Promise<Awaited<ReturnType<Calls[K]>>>;
}

/** ตัวที่ใช้ได้แม้ยังไม่มีบริษัท (more-calls.ts › authCalls) */
export function callAccount<K extends keyof typeof authCalls>(name: K, ...args: Tail<Parameters<(typeof authCalls)[K]>>): Promise<Awaited<ReturnType<(typeof authCalls)[K]>>> {
  return readData(`account.call.${name}` as never, { args: encode(args) }) as Promise<Awaited<ReturnType<(typeof authCalls)[K]>>>;
}

/** ชื่อตำแหน่งสูงสุด + กติกาความปลอดภัย + เมนู — โครงหน้าและหน้าเนื้อหาใช้ชุดเดียวกัน ขอครั้งเดียวต่อหน้า */
export const shellBoot = cache(() => callAccount("shellBoot"));

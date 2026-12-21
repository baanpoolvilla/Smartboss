import "server-only";

import { encode } from "./codec";
import { readData } from "./read";
import type { Calls } from "./calls";

type Tail<T extends unknown[]> = T extends [unknown, ...infer R] ? R : never;

/**
 * เรียกฟังก์ชันอ่านข้อมูลทีละตัวผ่าน API กลาง (ดู calls.ts) — ใช้ในหน้าเว็บแทนการเรียกฐานข้อมูลตรง
 * สวิตช์ปิด = เรียกฟังก์ชันเดียวกันตรง ๆ ผลเหมือนกัน
 */
export function callData<K extends keyof Calls>(name: K, ...args: Tail<Parameters<Calls[K]>>): Promise<Awaited<ReturnType<Calls[K]>>> {
  return readData(`call.${name}` as never, { args: encode(args) }) as Promise<Awaited<ReturnType<Calls[K]>>>;
}

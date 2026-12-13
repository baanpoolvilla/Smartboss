"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireOrg } from "@smartboss/auth";
import {
  OwnershipError,
  cancelOwnershipTransfer,
  claimOwnership,
  decideOwnershipTransfer,
  requestOwnershipTransfer,
} from "@/modules/admin/data/ownership";
import { startSession } from "@/lib/onboarding/start-session";

/** เจ้าของบริษัท: ขอโอน / ยกเลิก / รับ-ปฏิเสธ / รับเป็นเจ้าของ (บริษัทที่ยังไม่มี) — 13/12/2569 */
type Result = { ok: true } | { ok: false; error: string };

async function client() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown", ua: h.get("user-agent") ?? "" };
}

async function run(fn: () => Promise<unknown>): Promise<Result> {
  try {
    await fn();
    revalidatePath("/admin/organization");
    revalidatePath("/account");
    return { ok: true };
  } catch (e) {
    if (e instanceof OwnershipError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function requestTransferAction(input: { toUserId: string; password: string }): Promise<Result> {
  const s = await requireOrg();
  const { ip } = await client();
  return run(() => requestOwnershipTransfer(s.orgId, s.userId, input.toUserId, input.password, ip));
}

export async function cancelTransferAction(): Promise<Result> {
  const s = await requireOrg();
  return run(() => cancelOwnershipTransfer(s.orgId, s.userId));
}

export async function decideTransferAction(input: { id: string; accept: boolean }): Promise<Result> {
  const s = await requireOrg();
  const { ip, ua } = await client();
  return run(async () => {
    await decideOwnershipTransfer(s.orgId, s.userId, input.id, input.accept, ip);
    // รับแล้วได้สิทธิ์เจ้าของทันที ไม่ต้องรอ token รอบหน้า
    if (input.accept) await startSession(s.userId, ip, ua, "TOKEN_REFRESH");
  });
}

export async function claimOwnershipAction(): Promise<Result> {
  const s = await requireOrg();
  const { ip, ua } = await client();
  return run(async () => {
    await claimOwnership(s.orgId, s.userId, s.roles);
    await startSession(s.userId, ip, ua, "TOKEN_REFRESH");
  });
}

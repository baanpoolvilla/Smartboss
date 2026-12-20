/**
 * ตรวจสลิปกับ SlipOK (API Guide 1.8) — ไม่ตั้ง SLIPOK_BRANCH_ID/SLIPOK_API_KEY = ให้คนตรวจเอง
 * บัญชีรับเงินผูกไว้ที่ฝั่ง SlipOK (โอนผิดบัญชี = รหัส 1014)
 */
export type SlipVerdict =
  | { result: "approved"; transRef: string }
  | { result: "rejected"; reason: string }
  | { result: "manual"; reason: string };

const REJECT: Record<number, string> = {
  1006: "ไฟล์รูปเสีย อ่านไม่ได้",
  1007: "ไม่พบ QR ในสลิป หรือไม่พบรายการโอนนี้",
  1008: "QR ในรูปไม่ใช่สลิปโอนเงิน",
  1013: "ยอดเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ",
  1014: "บัญชีรับเงินในสลิปไม่ใช่บัญชีของ SmartBoss",
};

/** ตัดสินจากคำตอบของ SlipOK · notBefore = สลิปต้องไม่เก่ากว่านี้ (กันเอาสลิปเก่ามาใช้) */
export function judgeSlipResponse(body: unknown, expected: { amount: number; notBefore: Date }): SlipVerdict {
  const b = (body ?? {}) as { code?: number; data?: { success?: boolean; transRef?: string; amount?: number; transDate?: string } };
  if (b.code !== undefined) {
    const reason = REJECT[b.code];
    if (reason) return { result: "rejected", reason };
    return { result: "manual", reason: b.code === 1012 ? "สลิปนี้เคยถูกส่งตรวจแล้ว รอทีมงานตรวจ" : `ตรวจอัตโนมัติไม่ได้ (รหัส ${b.code})` };
  }
  const d = b.data;
  if (!d?.success || !d.transRef) return { result: "manual", reason: "อ่านคำตอบจากบริการตรวจสลิปไม่ได้" };
  if (Math.abs(Number(d.amount) - expected.amount) > 0.005) return { result: "rejected", reason: REJECT[1013]! };
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(d.transDate ?? "");
  if (!m || new Date(`${m[1]}-${m[2]}-${m[3]}T23:59:59+07:00`) < expected.notBefore) {
    return { result: "manual", reason: "วันที่โอนเก่ากว่าที่คาด รอทีมงานตรวจ" };
  }
  return { result: "approved", transRef: d.transRef };
}

export async function checkSlip(
  file: File,
  expected: { amount: number; notBefore: Date },
  env: Record<string, string | undefined> = process.env,
): Promise<SlipVerdict> {
  const branch = env.SLIPOK_BRANCH_ID?.trim();
  const key = env.SLIPOK_API_KEY?.trim();
  if (!branch || !key) return { result: "manual", reason: "รอทีมงานตรวจสลิป" };
  const form = new FormData();
  form.set("files", file);
  form.set("log", "true");
  form.set("amount", String(expected.amount));
  try {
    const res = await fetch(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(branch)}`, {
      method: "POST",
      headers: { "x-authorization": key },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    return judgeSlipResponse(await res.json(), expected);
  } catch (err) {
    console.error("[billing] slip check failed", err instanceof Error ? err.message : err);
    return { result: "manual", reason: "บริการตรวจสลิปไม่ตอบ รอทีมงานตรวจ" };
  }
}

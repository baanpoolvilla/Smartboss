import { randomUUID } from "node:crypto";

import { fallbackRetryKey, sendWithTextFallback } from "@/lib/line-flex";
import { reportError } from "@/lib/sentry-lite";
import { isTransientPushStatus, PUSH_RETRY_DELAYS_MS, sendWithRetry, TransientSendError } from "@/lib/push-retry";

/**
 * ยิงข้อความเข้า LINE หนึ่งครั้งสำหรับงานในคิว — TOR แถว 27–28
 * ล้มชั่วคราว (เน็ต / 408 / 429 / 5xx) = โยน TransientSendError ให้คิวลองใหม่ · ล้มถาวร (400, 401, โควตาเดือนหมด) = คืน ok:false
 * retryKey เดิมทุกครั้งที่ลอง: ถ้ารอบก่อนถึง LINE แล้ว LINE ตอบ 409 และไม่ส่งซ้ำ (จำไว้ 24 ชม.)
 */
export async function postLineOnce(
  token: string,
  to: string,
  text: string,
  retryKey: string,
  fetcher: typeof fetch = fetch,
  /** หน้าที่ปุ่มบนการ์ดเปิด (lib/line-flex.ts) */
  url?: string | null,
): Promise<{ ok: boolean; status: number }> {
  let res: Response;
  try {
    res = await sendWithTextFallback(text, url, (messages, fallback) =>
      fetcher("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Line-Retry-Key": fallback ? fallbackRetryKey(retryKey) : retryKey },
        body: JSON.stringify({ to, messages }),
        signal: AbortSignal.timeout(8000),
      }),
    );
  } catch (err) {
    throw new TransientSendError(`LINE: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.ok || res.status === 409) return { ok: true, status: res.status };
  // 429 มีสองแบบ: ยิงถี่ไป (รอแล้วหาย) กับโควตาข้อความของเดือนหมด (ลองใหม่ไม่ช่วย)
  if (res.status === 429 && /monthly limit/i.test(await res.text().catch(() => ""))) return { ok: false, status: 429 };
  if (isTransientPushStatus(res.status)) throw new TransientSendError(`LINE: HTTP ${res.status}`);
  return { ok: false, status: res.status };
}

/** ผลสุดท้ายของข้อความหนึ่งข้อความ หลังลองครบแล้ว */
export interface LinePushResult {
  ok: boolean;
  error: string | null;
}

/**
 * ส่งตรง (ไม่ผ่านคิว) พร้อมลองใหม่เมื่อล้มชั่วคราว — TOR แถว 28
 * รอบแรกผู้เรียกรอผล · รอบต่อไปทำเบื้องหลัง (5 วิ, 30 วิ, 2 นาที) ปุ่มบันทึกไม่ช้าลง · retry key เดียวตลอด จึงไม่ส่งซ้ำ
 * onFinal เรียกครั้งเดียวด้วยผลสุดท้าย · คืน true เมื่อรอบแรกส่งสำเร็จ · ไม่ throw
 * รอบที่เหลืออยู่ในหน่วยความจำ รีสตาร์ตระหว่างรอ = หาย (เปิดคิว QUEUE_BULL=1 ถ้าต้องการให้ไม่หาย)
 */
export async function pushLineWithRetry(
  token: string,
  to: string,
  text: string,
  opts: { url?: string | null; onFinal?: (result: LinePushResult) => unknown; delays?: readonly number[] } = {},
): Promise<boolean> {
  const retryKey = randomUUID();
  const delays = opts.delays ?? PUSH_RETRY_DELAYS_MS;
  let attempt = 0;
  let delivered = false;
  const finish = async (result: LinePushResult) => {
    delivered = result.ok;
    // จดผลไม่ได้ต้องไม่ทำให้ส่งซ้ำ
    try {
      await opts.onFinal?.(result);
    } catch (err) {
      console.error("[line] จดผลการส่งไม่สำเร็จ", err);
    }
    return "done" as const;
  };
  await sendWithRetry(async () => {
    attempt += 1;
    try {
      const res = await postLineOnce(token, to, text, retryKey, fetch, opts.url);
      return finish({ ok: res.ok, error: res.ok ? null : `HTTP ${res.status}` });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      if (err instanceof TransientSendError && attempt <= delays.length) return "retry";
      console.error(`[line] ส่งไม่สำเร็จ ลองแล้ว ${attempt} ครั้ง: ${error}`);
      void reportError(new Error(`ส่ง LINE ไม่สำเร็จ ลองแล้ว ${attempt} ครั้ง: ${error}`), "/line/push");
      return finish({ ok: false, error });
    }
  }, delays);
  return delivered;
}

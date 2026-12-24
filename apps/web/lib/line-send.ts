import { fallbackRetryKey, sendWithTextFallback } from "@/lib/line-flex";
import { isTransientPushStatus, TransientSendError } from "@/lib/push-retry";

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

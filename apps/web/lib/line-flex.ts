import { createHash } from "node:crypto";

/**
 * แจ้งเตือน LINE แบบการ์ด (Flex Message) มีปุ่มเปิดหน้าที่เกี่ยวข้อง — TOR แถว 19
 * ปิดเป็นค่าเริ่มต้น (LINE_FLEX=1 = เปิด) · การ์ดสร้างจากข้อความเดิม: บรรทัดแรก = หัวข้อ ที่เหลือ = รายละเอียด
 * LINE ไม่รับการ์ด (400) = ส่งข้อความธรรมดาแทนหนึ่งครั้ง · ล้มแบบอื่นไม่ส่งแทน เพราะการ์ดอาจถึงผู้รับไปแล้ว
 */
type Env = Record<string, string | undefined>;
export type LineMessage = { type: "text"; text: string } | { type: "flex"; altText: string; contents: object };

const ALT_MAX = 400;
const TITLE_MAX = 200;
const BODY_MAX = 1000;
const URL_MAX = 1000;

/** ลิงก์เต็มของหน้าในเว็บ · ไม่ได้ตั้งโดเมน หรือไม่ใช่ https = null (การ์ดไม่มีปุ่ม) */
export function appLink(path: string | null | undefined, env: Env = process.env): string | null {
  const origin = (env.NEXT_PUBLIC_APP_ORIGIN || process.env.NEXT_PUBLIC_APP_ORIGIN)?.trim();
  if (!origin || !path?.startsWith("/") || path.startsWith("//")) return null;
  return httpsUrl(origin.replace(/\/+$/, "") + path);
}

function httpsUrl(raw: string | null | undefined): string | null {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && url.href.length <= URL_MAX ? url.href : null;
  } catch {
    return null;
  }
}

/** ตัดให้ไม่เกิน max โดยไม่ผ่ากลางอิโมจิ */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

/** ข้อความที่จะส่ง — ปิดสวิตช์หรือไม่มีเนื้อหา = ข้อความธรรมดาเหมือนเดิม */
export function lineMessages(text: string, url?: string | null, env: Env = process.env): LineMessage[] {
  const plain: LineMessage[] = [{ type: "text", text }];
  if (env.LINE_FLEX !== "1") return plain;
  const [first = "", ...rest] = text.trim().split("\n");
  const title = first.trim();
  if (!title) return plain;
  const body = rest.join("\n").trim();
  const link = httpsUrl(url);
  // การ์ดต้องตัดข้อความแต่ไม่มีปุ่มให้อ่านต่อ = ส่งเต็มแบบเดิมดีกว่า
  if (!link && (title.length > TITLE_MAX || body.length > BODY_MAX)) return plain;
  return [
    {
      type: "flex",
      altText: clip(text, ALT_MAX),
      contents: {
        type: "bubble",
        body: {
          type: "box",
          layout: "vertical",
          spacing: "md",
          contents: [
            { type: "text", text: clip(title, TITLE_MAX), weight: "bold", size: "md", color: "#1b2537", wrap: true },
            ...(body ? [{ type: "text", text: clip(body, BODY_MAX), size: "sm", color: "#4b5563", wrap: true }] : []),
          ],
        },
        ...(link
          ? {
              footer: {
                type: "box",
                layout: "vertical",
                contents: [{ type: "button", style: "primary", color: "#1b2537", height: "sm", action: { type: "uri", label: "เปิดดู", uri: link } }],
              },
            }
          : {}),
      },
    },
  ];
}

/** ส่งครั้งเดียว · การ์ดถูกปฏิเสธ (400 เท่านั้น) = ส่งข้อความเดิมหนึ่งครั้ง */
export async function sendWithTextFallback(
  text: string,
  url: string | null | undefined,
  send: (messages: LineMessage[], fallback: boolean) => Promise<Response>,
): Promise<Response> {
  const messages = lineMessages(text, url);
  const res = await send(messages, false);
  if (res.status !== 400 || messages[0]?.type !== "flex") return res;
  return send([{ type: "text", text }], true);
}

/** รหัสกันส่งซ้ำของข้อความสำรอง — คิดจากรหัสงานเดิม คิวลองใหม่กี่รอบก็ได้รหัสเดียวกัน */
export function fallbackRetryKey(retryKey: string): string {
  const h = createHash("sha256").update(`${retryKey}:text`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** ต้องตรงกับ Module.code ใน DB (migration 20261226100000_line_inbox) */
export const LINE_INBOX_CODE = "line_inbox";
export const LINE_INBOX_PATH = "/chat-report/line-inbox";

export const LINE_INBOX_STATUSES = ["open", "replied", "closed"] as const;
export type LineInboxStatus = (typeof LINE_INBOX_STATUSES)[number];
export const STATUS_LABELS: Record<LineInboxStatus, string> = { open: "รอตอบ", replied: "ตอบแล้ว", closed: "ปิดเรื่อง" };

/** สติกเกอร์ที่ LINE อนุญาตให้บอทส่งได้ (ชุดมาตรฐาน) */
export const SENDABLE_STICKERS: { packageId: string; stickerId: string }[] = [
  ...["52002734", "52002735", "52002736", "52002738", "52002739", "52002741"].map((stickerId) => ({ packageId: "11537", stickerId })),
  ...["1988", "1989", "1990", "1991", "1992", "1993"].map((stickerId) => ({ packageId: "446", stickerId })),
];

export const stickerImageUrl = (stickerId: string) => `https://stickershop.line-scdn.net/stickershop/v1/sticker/${stickerId.replace(/\D/g, "")}/android/sticker.png`;

/** ไฟล์แนบใบงานเป็นวิดีโอไหม (ผู้ใช้ 21/12/2569 "วิดีโอในเครื่องก็ใส่ได้เลย") — เก็บรวมในช่องรูปของใบงาน แยกด้วยนามสกุล */
export const isVideoUrl = (url: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
export const videoMime = (url: string) => (/\.webm(\?|$)/i.test(url) ? "video/webm" : /\.mov(\?|$)/i.test(url) ? "video/quicktime" : "video/mp4");
export const WO_MEDIA_ACCEPT = "image/*,video/mp4,video/webm,video/quicktime";

/** นามสกุลวิดีโอจากเนื้อไฟล์จริง (ไม่เชื่อชื่อไฟล์อย่างเดียว) — ไม่ใช่วิดีโอ = null */
export function videoExtOf(head: Uint8Array, name: string): "mp4" | "webm" | "mov" | null {
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return "webm";
  if (String.fromCharCode(...head.slice(4, 8)) !== "ftyp") return null;
  const brand = String.fromCharCode(...head.slice(8, 12));
  // HEIC/AVIF ก็ใช้กล่อง ftyp — เป็นรูป ไม่ใช่วิดีโอ
  if (/^(heic|heix|hevc|mif1|msf1|avif|avis)$/.test(brand)) return null;
  return brand === "qt  " || /\.mov$/i.test(name) ? "mov" : "mp4";
}

/**
 * ลิงก์วิดีโอ/เอกสารตอนเปิดใบงาน (ผู้ใช้ 21/12/2569) — ต่อท้ายช่องรายละเอียด ไม่ต้องมีคอลัมน์ใหม่
 * แก้/ลบทีหลังได้ด้วยการแก้รายละเอียดใบงาน · หน้าใบงานทำให้กดลิงก์ได้
 */
export const WO_LINKS_MAX = 10;

/** รับเฉพาะ http/https — พิมพ์ไม่ใส่ https:// เติมให้ · อย่างอื่น (javascript: ฯลฯ) ไม่รับ */
export function cleanLink(raw: string): string | null {
  const t = raw.trim();
  if (!t || /\s/.test(t)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".") ? u.href : null;
  } catch {
    return null;
  }
}

export function appendLinks(description: string, raw: string[]): { description: string; bad: string[] } {
  const bad: string[] = [];
  const links: string[] = [];
  for (const r of raw) {
    if (!r.trim()) continue;
    const l = cleanLink(r);
    if (!l) bad.push(r.trim());
    else if (!links.includes(l)) links.push(l);
  }
  const text = [description.trim(), links.slice(0, WO_LINKS_MAX).join("\n")].filter(Boolean).join("\n\n");
  return { description: text, bad };
}

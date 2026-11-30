/**
 * อ่านสารบัญไฟล์ .zip (central directory) — ไว้แสดงรายชื่อไฟล์ข้างในบนหน้าดูไฟล์
 * อ่านอย่างเดียว ไม่แตกไฟล์ ไม่รันอะไร · ชื่อไฟล์ไทยจาก Windows (ไม่ได้ติดธง UTF-8) ถอดด้วย windows-874
 */
export interface ZipEntry {
  name: string;
  size: number | null;
  dir: boolean;
}

export interface ZipListing {
  entries: ZipEntry[];
  total: number;
}

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const MAX_COMMENT = 0xffff;

function decodeName(bytes: Uint8Array, utf8Flag: boolean): string {
  if (!utf8Flag) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      try {
        return new TextDecoder("windows-874").decode(bytes);
      } catch {
        return new TextDecoder("latin1").decode(bytes);
      }
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/** null = ไม่ใช่ซิปหรือสารบัญเสีย */
export function listZip(buf: Uint8Array, maxEntries = 2000): ZipListing | null {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const len = buf.byteLength;
  if (len < 22) return null;
  let eocd = -1;
  for (let i = len - 22; i >= Math.max(0, len - 22 - MAX_COMMENT); i--) {
    if (dv.getUint32(i, true) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const total = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  if (off >= len) return null;

  const entries: ZipEntry[] = [];
  for (let n = 0; n < total && entries.length < maxEntries; n++) {
    if (off + 46 > len || dv.getUint32(off, true) !== CEN_SIG) break;
    const flags = dv.getUint16(off + 8, true);
    const rawSize = dv.getUint32(off + 24, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commentLen = dv.getUint16(off + 32, true);
    if (off + 46 + nameLen > len) break;
    const name = decodeName(buf.subarray(off + 46, off + 46 + nameLen), (flags & 0x800) !== 0).replace(/\\/g, "/");
    const dir = name.endsWith("/");
    entries.push({ name, dir, size: dir ? null : rawSize === 0xffffffff ? null : rawSize });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, total: Math.max(total, entries.length) };
}

/** อ่านผล `7zz l -slt` — บล็อกละไฟล์หลังเส้น ---------- */
export function parse7zList(lines: string[]): ZipEntry[] {
  const entries: ZipEntry[] = [];
  const start = lines.findIndex((l) => l.startsWith("----------"));
  if (start < 0) return entries;
  let cur: Record<string, string> = {};
  const flush = () => {
    if (cur.Path) {
      const dir = cur.Folder === "+" || (cur.Attributes ?? "").startsWith("D");
      const name = cur.Path.replace(/\\/g, "/") + (dir ? "/" : "");
      entries.push({ name, dir, size: dir || !cur.Size ? null : Number(cur.Size) });
    }
    cur = {};
  };
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const m = /^([A-Za-z ]+?) = (.*)$/.exec(line);
    if (m) cur[m[1]!] = m[2]!;
  }
  flush();
  return entries;
}

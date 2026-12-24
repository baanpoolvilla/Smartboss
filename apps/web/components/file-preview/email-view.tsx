"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Paperclip } from "lucide-react";

import { extOfName, previewApi } from "@/lib/doc-preview";
import { useCommonTx } from "@/lib/area-tx/common";
import type { AreaTx } from "@/lib/area-tx/core";

/**
 * อีเมลที่ส่งต่อมาเป็นไฟล์ — .eml (postal-mime) และ .msg ของ Outlook (msgreader) อ่านในหน้าเว็บ
 * เนื้ออีเมล HTML อยู่ในกรอบแยก: ไม่รันสคริปต์ ไม่โหลดรูป/ไฟล์จากเว็บภายนอก (กันรูปติดตามว่าเปิดอ่าน)
 * รูปที่แนบในตัวอีเมล (cid:) แสดงได้ · ไฟล์แนบกดดาวน์โหลดได้ทีละไฟล์
 */
type Mail = {
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: string;
  html: string | null;
  text: string;
  files: { name: string; size: number; blob: Blob }[];
};

const addr = (a?: { name?: string; address?: string; email?: string } | null) =>
  !a ? "" : a.name && (a.address || a.email) ? `${a.name} <${a.address || a.email}>` : a.name || a.address || a.email || "";

function fmtDate(tx: AreaTx, s?: string): string {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString(tx.en ? "en-GB" : "th-TH", { dateStyle: "medium", timeStyle: "short" });
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const toBytes = (c: ArrayBuffer | string | Uint8Array) =>
  typeof c === "string" ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c);

async function dataUrl(bytes: Uint8Array, type: string): Promise<string> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsDataURL(new Blob([bytes as BlobPart], { type }));
  });
}

async function readEml(tx: AreaTx, buf: ArrayBuffer): Promise<Mail> {
  const { default: PostalMime } = await import("postal-mime");
  const m = await PostalMime.parse(buf);
  let html = m.html ?? null;
  const files: Mail["files"] = [];
  for (const a of m.attachments) {
    const bytes = toBytes(a.content);
    const cid = a.contentId?.replace(/^<|>$/g, "");
    if (html && cid && html.includes(`cid:${cid}`) && a.mimeType.startsWith("image/")) {
      html = html.split(`cid:${cid}`).join(await dataUrl(bytes, a.mimeType));
      continue;
    }
    files.push({ name: a.filename || tx.raw("k96"), size: bytes.byteLength, blob: new Blob([bytes as BlobPart], { type: a.mimeType }) });
  }
  return {
    subject: m.subject ?? "",
    from: addr(m.from),
    to: (m.to ?? []).map(addr).join(", "),
    cc: (m.cc ?? []).map(addr).join(", "),
    date: fmtDate(tx, m.date),
    html,
    text: m.text ?? "",
    files,
  };
}

async function readMsg(tx: AreaTx, buf: ArrayBuffer): Promise<Mail> {
  // แพ็กเกจเป็น CommonJS — บางตัว bundle ห่อ default มาอีกชั้น
  const mod = (await import("@kenjiuno/msgreader")) as unknown as { default: { default?: unknown } };
  const MsgReader = (mod.default.default ?? mod.default) as typeof import("@kenjiuno/msgreader").default;
  const r = new MsgReader(buf);
  const d = r.getFileData();
  let html = d.bodyHtml ?? (d.html ? new TextDecoder().decode(d.html) : null);
  const files: Mail["files"] = [];
  for (const att of d.attachments ?? []) {
    if (att.innerMsgContent) continue;
    const a = r.getAttachment(att);
    const bytes = toBytes(a.content);
    const cid = att.pidContentId;
    const type = att.attachMimeTag || "application/octet-stream";
    if (html && cid && html.includes(`cid:${cid}`)) {
      html = html.split(`cid:${cid}`).join(await dataUrl(bytes, type));
      continue;
    }
    files.push({ name: a.fileName || tx.raw("k96"), size: bytes.byteLength, blob: new Blob([bytes as BlobPart], { type }) });
  }
  const rec = (t: "to" | "cc") => (d.recipients ?? []).filter((x) => (x.recipType ?? "to") === t).map(addr).join(", ");
  return {
    subject: d.subject ?? "",
    from: addr({ name: d.senderName, email: d.senderSmtpAddress || d.senderEmail }),
    to: rec("to"),
    cc: rec("cc"),
    date: fmtDate(tx, d.clientSubmitTime || d.messageDeliveryTime),
    html,
    text: d.body ?? "",
    files,
  };
}

/** กรอบแยกของเนื้ออีเมล — ห้ามโหลดอะไรจากภายนอก (รูปติดตาม) ลิงก์เปิดแท็บใหม่ */
function safeDoc(html: string): string {
  const head =
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">` +
    `<base target="_blank"><style>body{font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;margin:16px;color:#111;word-wrap:break-word}img{max-width:100%;height:auto}</style>`;
  return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
}

export function EmailView({ url, onFail }: { url: string; onFail: () => void }) {
  const tx = useCommonTx();
  const [mail, setMail] = useState<Mail | null>(null);
  const [links, setLinks] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    const made: string[] = [];
    (async () => {
      try {
        const res = await fetch(previewApi(url, "raw"));
        if (!res.ok) throw new Error(String(res.status));
        const buf = await res.arrayBuffer();
        const m = extOfName(url.split(/[?#]/)[0] ?? "") === "msg" ? await readMsg(tx, buf) : await readEml(tx, buf);
        if (!live) return;
        m.files.forEach((f) => made.push(URL.createObjectURL(f.blob)));
        setLinks(made);
        setMail(m);
      } catch (err) {
        console.error("[file-preview] อ่านอีเมลไม่สำเร็จ", err);
        if (live) onFail();
      }
    })();
    return () => {
      live = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  if (!mail) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-white">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full max-w-[980px] flex-col px-0 sm:px-6 sm:pb-6" data-testid="file-preview-email">
      <div className="shrink-0 space-y-1 bg-white px-4 py-3 text-sm text-neutral-800 sm:rounded-t">
        <h2 className="text-lg font-semibold text-neutral-900" data-testid="email-subject">{mail.subject || tx.raw("k97")}</h2>
        {mail.from && <p><span className="text-neutral-500">{tx.raw("k98")}</span>{mail.from}</p>}
        {mail.to && <p><span className="text-neutral-500">{tx.raw("k99")}</span>{mail.to}</p>}
        {mail.cc && <p><span className="text-neutral-500">{tx.raw("k100")}</span>{mail.cc}</p>}
        {mail.date && <p className="text-neutral-500">{mail.date}</p>}
        {mail.files.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2" data-testid="email-files">
            {mail.files.map((f, i) => (
              <a key={i} href={links[i]} download={f.name} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs hover:bg-neutral-100">
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-neutral-500">{fmtSize(f.size)}</span>
                <Download className="h-3.5 w-3.5 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 border-t border-neutral-200 bg-white sm:rounded-b">
        {mail.html ? (
          <iframe title={mail.subject} srcDoc={safeDoc(mail.html)} sandbox="allow-popups allow-popups-to-escape-sandbox" className="h-full w-full" data-testid="email-body" />
        ) : (
          <pre className="h-full overflow-auto whitespace-pre-wrap break-words p-4 font-sans text-sm text-neutral-900" data-testid="email-body-text">{mail.text}</pre>
        )}
      </div>
    </div>
  );
}

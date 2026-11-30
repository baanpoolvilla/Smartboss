"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { Download, ExternalLink, FileText, Folder, Loader2, RotateCw, X } from "lucide-react";

import { useBackToClose } from "@/lib/back-to-close";
import { docThumbSrc, fileUrlWithName } from "@/lib/doc-thumb";
import { extOfName, parseCsv, previewApi, previewKind } from "@/lib/doc-preview";
import type { ZipListing } from "@/lib/zip-listing";

import { AudioView, VideoView } from "./media-view";
import { Zoomable } from "./zoomable";

// ไลบรารีหนัก (three.js / SheetJS / ตัวอ่านอีเมล) โหลดเฉพาะตอนเปิดไฟล์ชนิดนั้น
const ModelView = dynamic(() => import("./model-view").then((m) => m.ModelView), { ssr: false });
const DxfView = dynamic(() => import("./dxf-view").then((m) => m.DxfView), { ssr: false });
const SheetView = dynamic(() => import("./sheet-view").then((m) => m.SheetView), { ssr: false });
const EmailView = dynamic(() => import("./email-view").then((m) => m.EmailView), { ssr: false });

/**
 * หน้าดูไฟล์ในแอป แบบ Google Drive (ผู้ใช้ 30/11/2569) — กดการ์ดไฟล์แล้วดูได้เลย ไม่ต้องดาวน์โหลด
 * แถบบนมีปุ่มดาวน์โหลดและเปิดในแท็บใหม่ · Esc / ปุ่มย้อนกลับ / ✕ ปิด
 * ไฟล์ชนิดไหนดูแบบไหน → lib/doc-preview.ts
 */
export interface PreviewFile {
  url: string;
  name: string;
  size?: number;
}

export function downloadHref(f: PreviewFile): string {
  return `${f.url}${f.url.includes("?") ? "&" : "?"}download=${encodeURIComponent(f.name)}`;
}

export function FilePreview({ file, onClose }: { file: PreviewFile; onClose: () => void }) {
  useBackToClose(true, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const kind = previewKind(file.url);
  const ext = extOfName(file.name) || extOfName(file.url);
  const btnBase = "h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white hover:bg-white/15";
  const btn = `inline-flex ${btnBase}`;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col bg-neutral-900" role="dialog" aria-modal="true" aria-label={`ดูไฟล์ ${file.name}`} data-testid="file-preview" data-no-preview>
      <div className="flex shrink-0 items-center gap-2 px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white sm:px-4">
        <button type="button" onClick={onClose} className={`${btn} w-10 justify-center px-0`} aria-label="ปิด">
          <X className="h-5 w-5" />
        </button>
        <span className="flex h-8 w-7 shrink-0 flex-col items-center justify-center rounded bg-white/15">
          <FileText className="h-3.5 w-3.5" />
          <span className="text-[7px] font-bold uppercase leading-none">{ext.slice(0, 4)}</span>
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={file.name}>{file.name}</span>
        <a href={fileUrlWithName(file.url, file.name)} target="_blank" rel="noreferrer" className={`hidden sm:inline-flex ${btnBase}`} title="เปิดในแท็บใหม่">
          <ExternalLink className="h-4 w-4" /> เปิดในแท็บใหม่
        </a>
        <a href={downloadHref(file)} className={btn} title="ดาวน์โหลด" data-testid="file-preview-download">
          <Download className="h-4 w-4" /> <span className="hidden sm:inline">ดาวน์โหลด</span>
        </a>
      </div>
      <div className="min-h-0 flex-1 overflow-auto" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <Body file={file} kind={kind} />
      </div>
    </div>,
    document.body
  );
}

/** เนื้อหน้าดูไฟล์อย่างเดียว (ไม่มีแถบบน) — ฝังในกรอบของโมดูลอื่น เช่น lightbox ห้องรายงาน
 *  ผู้เรียกต้องให้กรอบสูงแน่นอน พื้นเข้ม (bg-neutral-900) */
export function FilePreviewBody({ file }: { file: PreviewFile }) {
  return <Body file={file} kind={previewKind(file.url)} />;
}

function Body({ file, kind }: { file: PreviewFile; kind: ReturnType<typeof previewKind> }) {
  const [failed, setFailed] = useState(false);
  const [asPages, setAsPages] = useState(false);
  const fail = () => setFailed(true);
  if (failed) return <NoPreview file={file} />;
  if (kind === "sheet" && !asPages) return <SheetView url={file.url} onFail={() => setAsPages(true)} onPages={() => setAsPages(true)} />;
  if (kind === "pages" || kind === "sheet") return <PagesView file={file} />;
  if (kind === "text") return <TextView file={file} ext={extOfName(file.url)} />;
  if (kind === "image") return <ImageView file={file} onFail={fail} />;
  if (kind === "video") return <VideoView url={file.url} onFail={fail} />;
  if (kind === "audio") return <AudioView url={file.url} name={file.name} onFail={fail} />;
  if (kind === "model") return <ModelView url={file.url} onFail={fail} />;
  if (kind === "dxf") return <DxfView url={file.url} onFail={fail} />;
  if (kind === "psd") return <PsdView file={file} onFail={fail} />;
  if (kind === "archive") return <ArchiveView file={file} onFail={fail} />;
  if (kind === "email") return <EmailView url={file.url} onFail={fail} />;
  return <NoPreview file={file} />;
}

/** รูป — ซูม/เลื่อนได้ */
function ImageView({ file, onFail }: { file: PreviewFile; onFail: () => void }) {
  const [w, setW] = useState(1200);
  return (
    <Zoomable baseWidth={w} testId="file-preview-image-zoom">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={file.url}
        alt={file.name}
        onLoad={(e) => setW(Math.max(200, e.currentTarget.naturalWidth))}
        onError={onFail}
        className="block h-auto w-full rounded"
        data-testid="file-preview-image"
      />
    </Zoomable>
  );
}

/** Photoshop: ภาพรวมทั้งไฟล์ (ภาพที่ Photoshop บันทึกไว้ในไฟล์) — ไม่ได้แยกเลเยอร์ */
function PsdView({ file, onFail }: { file: PreviewFile; onFail: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [dims, setDims] = useState("");
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    let live = true;
    let objectUrl = "";
    (async () => {
      try {
        const [{ readPsd }, res] = await Promise.all([import("ag-psd"), fetch(previewApi(file.url, "raw"))]);
        if (!res.ok) throw new Error(String(res.status));
        const psd = readPsd(await res.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true });
        const canvas = psd.canvas as HTMLCanvasElement | undefined;
        if (!canvas) throw new Error("no composite");
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
        if (!blob) throw new Error("blob");
        objectUrl = URL.createObjectURL(blob);
        if (!live) return URL.revokeObjectURL(objectUrl);
        setDims(`${psd.width} × ${psd.height} px · ${psd.children?.length ?? 0} เลเยอร์`);
        setWidth(psd.width);
        setSrc(objectUrl);
      } catch {
        if (live) onFail();
      }
    })();
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.url]);
  if (!src) {
    return (
      <Center>
        <Loader2 className="h-7 w-7 animate-spin" />
        <p className="mt-3 text-sm">กำลังเปิดไฟล์ Photoshop…</p>
      </Center>
    );
  }
  return (
    <Zoomable baseWidth={width}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={file.name} className="block h-auto w-full rounded bg-[repeating-conic-gradient(#ddd_0_25%,#fff_0_50%)] bg-[length:16px_16px] shadow-lg" data-testid="file-preview-psd" />
      <p className="mt-2 text-center text-xs text-white/70">{dims} — ภาพรวมทั้งไฟล์ ดาวน์โหลดไปเปิดใน Photoshop เพื่อแก้เลเยอร์</p>
    </Zoomable>
  );
}

function fmtSize(n: number | null): string {
  if (n === null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** zip / rar / 7z / tar / gz: รายชื่อไฟล์ข้างใน */
function ArchiveView({ file, onFail }: { file: PreviewFile; onFail: () => void }) {
  const [list, setList] = useState<ZipListing | null>(null);
  useEffect(() => {
    let live = true;
    fetch(previewApi(file.url, "list"))
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as ZipListing;
        if (live) setList(j);
      })
      .catch(() => live && onFail());
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.url]);
  if (!list) {
    return (
      <Center>
        <Loader2 className="h-7 w-7 animate-spin" />
      </Center>
    );
  }
  const files = list.entries.filter((e) => !e.dir);
  if (list.entries.length === 0) {
    return (
      <Center>
        <p className="text-base font-semibold" data-testid="file-preview-zip-empty">ไฟล์บีบอัดนี้ไม่มีไฟล์ข้างใน</p>
        <a href={downloadHref(file)} className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-neutral-900">
          <Download className="h-4 w-4" /> ดาวน์โหลด
        </a>
      </Center>
    );
  }
  return (
    <div className="mx-auto max-w-[900px] px-2 pb-8 pt-2 sm:px-6">
      <p className="mb-2 text-sm text-white/80">ในไฟล์บีบอัดมี {files.length.toLocaleString()} ไฟล์ — ดาวน์โหลดแล้วแตกไฟล์เพื่อเปิดใช้งาน</p>
      <ul className="divide-y divide-neutral-100 overflow-hidden rounded bg-white text-[13px] text-neutral-900" data-testid="file-preview-zip">
        {list.entries.map((e, i) => {
          const depth = e.name.replace(/\/$/, "").split("/").length - 1;
          const label = e.name.replace(/\/$/, "").split("/").pop() || e.name;
          return (
            <li key={i} className="flex items-center gap-2 py-1.5 pr-3" style={{ paddingLeft: `${12 + Math.min(depth, 8) * 16}px` }}>
              {e.dir ? <Folder className="h-4 w-4 shrink-0 text-amber-500" /> : <FileText className="h-4 w-4 shrink-0 text-neutral-400" />}
              <span className={`min-w-0 flex-1 truncate ${e.dir ? "font-semibold" : ""}`} title={e.name}>{label}</span>
              <span className="shrink-0 text-xs text-neutral-500">{fmtSize(e.size)}</span>
            </li>
          );
        })}
      </ul>
      {list.total > list.entries.length && <p className="py-2 text-center text-xs text-white/70">แสดง {list.entries.length.toLocaleString()} รายการแรกจาก {list.total.toLocaleString()}</p>}
    </div>
  );
}

type Info = { state: "loading" } | { state: "ok"; pages: number; total: number } | { state: "busy" } | { state: "none" };

function PagesView({ file }: { file: PreviewFile }) {
  const [info, setInfo] = useState<Info>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(previewApi(file.url, "info"))
      .then(async (r) => {
        if (!live) return;
        if (r.ok) {
          const j = (await r.json()) as { pages: number; total: number };
          setInfo({ state: "ok", pages: j.pages, total: j.total });
        } else setInfo({ state: r.status === 503 ? "busy" : "none" });
      })
      .catch(() => live && setInfo({ state: "none" }));
    return () => {
      live = false;
    };
  }, [file.url, attempt]);

  if (info.state === "loading") {
    return (
      <Center>
        <Loader2 className="h-7 w-7 animate-spin" />
        <p className="mt-3 text-sm">กำลังเตรียมไฟล์ให้ดู… ไฟล์ Word / Excel / PowerPoint ครั้งแรกอาจใช้เวลาสักครู่</p>
      </Center>
    );
  }
  if (info.state === "busy") {
    return (
      <Center>
        <p className="text-sm">ตอนนี้เครื่องกำลังเตรียมไฟล์อื่นอยู่</p>
        <button
          type="button"
          onClick={() => {
            setInfo({ state: "loading" });
            setAttempt((n) => n + 1);
          }}
          className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-neutral-900"
        >
          <RotateCw className="h-4 w-4" /> ลองอีกครั้ง
        </button>
      </Center>
    );
  }
  if (info.state === "none") return <NoPreview file={file} />;
  return (
    <Zoomable baseWidth={980}>
      <div className="flex flex-col items-center gap-3" data-testid="file-preview-pages">
        {Array.from({ length: info.pages }, (_, i) => (
          <PageImage key={i} file={file} page={i + 1} />
        ))}
        <p className="py-2 text-center text-xs text-white/70">
          {info.pages === 1 && info.total === 1 ? "" : info.total > info.pages ? `แสดง ${info.pages} หน้าแรกจาก ${info.total} หน้า — ดาวน์โหลดเพื่อดูทั้งหมด` : `ทั้งหมด ${info.total} หน้า`}
        </p>
      </div>
    </Zoomable>
  );
}

function PageImage({ file, page }: { file: PreviewFile; page: number }) {
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  if (failed) {
    return (
      <div className="flex aspect-[1/1.3] w-full items-center justify-center rounded bg-white/10 text-sm text-white">
        <button type="button" onClick={() => { setFailed(false); setN((x) => x + 1); }} className="inline-flex items-center gap-1.5 underline">
          <RotateCw className="h-4 w-4" /> โหลดหน้า {page} ไม่สำเร็จ แตะเพื่อลองใหม่
        </button>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`${previewApi(file.url, { page })}${n ? `&r=${n}` : ""}`}
      alt={`หน้า ${page}`}
      loading={page <= 2 ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
      className="block min-h-40 w-full rounded bg-white shadow-lg"
    />
  );
}

function TextView({ file, ext }: { file: PreviewFile; ext: string }) {
  const [text, setText] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(previewApi(file.url, "text"))
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const t = await r.text();
        if (!live) return;
        setTruncated(r.headers.get("X-Preview-Truncated") === "1");
        setText(t);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [file.url]);

  if (failed) return <NoPreview file={file} />;
  if (text === null) {
    return (
      <Center>
        <Loader2 className="h-7 w-7 animate-spin" />
      </Center>
    );
  }
  const cut = truncated ? <p className="py-2 text-center text-xs text-white/70">ไฟล์ยาวเกินจะแสดงทั้งหมด — ดาวน์โหลดเพื่อดูส่วนที่เหลือ</p> : null;
  if (ext === "html" || ext === "htm") {
    // กรอบแยก: สคริปต์ในไฟล์รันได้ แต่ไม่มี allow-same-origin จึงแตะคุกกี้/หน้าแอปไม่ได้
    return (
      <div className="flex h-full flex-col px-0 pb-0 sm:px-6 sm:pb-6">
        <iframe
          title={file.name}
          srcDoc={text}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals"
          referrerPolicy="no-referrer"
          className="min-h-0 w-full flex-1 bg-white sm:rounded"
          data-testid="file-preview-html"
        />
        {cut}
      </div>
    );
  }
  if (ext === "csv" || ext === "tsv") {
    const rows = parseCsv(text, 500, ext === "tsv" ? "\t" : ",");
    const [head, ...body] = rows;
    return (
      <div className="mx-auto max-w-[1200px] px-2 pb-8 pt-2 sm:px-6">
        <div className="overflow-auto rounded bg-white" data-testid="file-preview-csv">
          <table className="min-w-full border-collapse text-[13px] text-neutral-900">
            {head && (
              <thead className="sticky top-0 bg-neutral-100">
                <tr>{head.map((c, i) => <th key={i} className="whitespace-nowrap border-b border-neutral-200 px-3 py-2 text-left font-semibold">{c}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {body.map((r, i) => (
                <tr key={i} className="odd:bg-white even:bg-neutral-50">
                  {r.map((c, j) => <td key={j} className="whitespace-nowrap border-b border-neutral-100 px-3 py-1.5">{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length >= 500 && <p className="py-2 text-center text-xs text-white/70">แสดง 500 แถวแรก — ดาวน์โหลดเพื่อดูทั้งหมด</p>}
        {cut}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[980px] px-2 pb-8 pt-2 sm:px-6">
      <pre className="whitespace-pre-wrap break-words rounded bg-white p-4 font-mono text-[13px] text-neutral-900" data-testid="file-preview-text">{text}</pre>
      {cut}
    </div>
  );
}

/** บอกทางออกตามชนิดไฟล์ — ไฟล์ CAD/SketchUp ไม่มีตัวเปิดบนเว็บ */
function noPreviewHint(file: PreviewFile): string {
  const ext = extOfName(file.name) || extOfName(file.url);
  if (ext === "dwg") return "ไฟล์ AutoCAD (.dwg) เปิดบนเว็บไม่ได้ — ดาวน์โหลดไปเปิดในโปรแกรม หรือขอผู้ส่งเป็น .dxf หรือ PDF จะดูในแอปได้เลย";
  if (ext === "skp" || ext === "rvt" || ext === "rfa" || ext === "3ds" || ext === "max" || ext === "blend")
    return "ไฟล์งานออกแบบนี้เปิดบนเว็บไม่ได้ — ดาวน์โหลดไปเปิดในโปรแกรม หรือขอผู้ส่ง Export เป็น .glb หรือ PDF จะดูในแอปได้เลย";
  return "ดาวน์โหลดไปเปิดในเครื่องได้เลย";
}

function NoPreview({ file }: { file: PreviewFile }) {
  const thumb = docThumbSrc({ url: file.url });
  const [thumbOk, setThumbOk] = useState(true);
  return (
    <Center>
      {thumb && thumbOk && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb} alt="" onError={() => setThumbOk(false)} className="mb-4 max-h-[45vh] w-auto rounded bg-white shadow-lg" />
      )}
      <p className="text-base font-semibold" data-testid="file-preview-none">ไฟล์นี้ดูในแอปไม่ได้</p>
      <p className="mt-1 max-w-md text-sm text-white/70">{noPreviewHint(file)}</p>
      <a href={downloadHref(file)} className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-neutral-900">
        <Download className="h-4 w-4" /> ดาวน์โหลด
      </a>
    </Center>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 text-center text-white">{children}</div>;
}

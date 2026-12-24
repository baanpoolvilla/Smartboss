"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { previewApi } from "@/lib/doc-preview";
import { useCommonTx } from "@/lib/area-tx/common";

/**
 * แบบ CAD .dxf — dxf-viewer (three.js) วาดเส้นแบบ ลากเลื่อน · ล้อเมาส์/สองนิ้วซูม
 * ตัวอักษรในแบบใช้ฟอนต์ Sarabun (public/fonts/dxf, OFL) ภาษาไทยขึ้นได้
 * .dwg ไม่ใช่ไฟล์นี้ — ไม่มีตัวเปิดบนเว็บ ให้ผู้ส่ง Save As เป็น .dxf หรือ PDF
 */
const FONTS = ["/fonts/dxf/sarabun-latin-400-normal.woff", "/fonts/dxf/sarabun-thai-400-normal.woff"];

export function DxfView({ url, onFail }: { url: string; onFail: () => void }) {
  const tx = useCommonTx();
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true;
    let viewer: { Destroy(): void } | null = null;
    (async () => {
      try {
        const [{ DxfViewer }, THREE] = await Promise.all([import("dxf-viewer"), import("three")]);
        if (!live) return;
        const v = new DxfViewer(el, { clearColor: new THREE.Color("#1f2326"), autoResize: true, colorCorrection: true, antialias: true });
        viewer = v;
        await v.Load({ url: previewApi(url, "raw"), fonts: FONTS, progressCbk: null, workerFactory: null });
        if (live) setReady(true);
      } catch (err) {
        console.error("[file-preview] เปิดแบบ dxf ไม่สำเร็จ", err);
        if (live) onFail();
      }
    })();
    return () => {
      live = false;
      viewer?.Destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return (
    <div className="relative h-full w-full" data-testid="file-preview-dxf">
      <div ref={box} className="absolute inset-0" />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-white">
          <Loader2 className="h-7 w-7 animate-spin" />
          <p className="mt-3 text-sm">{tx.raw("k94")}</p>
        </div>
      )}
      {ready && (
        <p className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 rounded-full bg-black/55 px-3 py-1.5 text-xs text-white" data-testid="file-preview-dxf-ready">{tx.raw("k95")}</p>
      )}
    </div>
  );
}

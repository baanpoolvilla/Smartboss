"use client";

import { useEffect } from "react";
import { Button } from "@smartboss/ui/components/button";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";

/**
 * เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ — เลือก "บันทึกเป็น PDF" ได้จากหน้าต่างเดียวกัน
 * ชื่อไฟล์ PDF ที่เบราว์เซอร์เสนอมาจากชื่อหน้า จึงสลับเป็น `fileName` เฉพาะตอนพิมพ์ (กดปุ่มหรือ Ctrl+P)
 */
export function PrintButton({ fileName }: { fileName: string }) {
  const tx = useHrUiTx();
  useEffect(() => {
    let previous: string | null = null;
    const before = () => {
      previous = document.title;
      document.title = fileName;
    };
    const after = () => {
      if (previous !== null) document.title = previous;
      previous = null;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [fileName]);

  return (
    <Button type="button" onClick={() => window.print()}>{tx.raw("k369")}</Button>
  );
}

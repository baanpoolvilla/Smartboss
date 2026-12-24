"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { deletePropertyAction, setPropertyArchivedAction } from "../actions";
import { useTranslations } from "next-intl";

/**
 * เลิกใช้บ้าน / ใช้ต่อ / ลบจริง (ผู้ใช้ 31/10/2569 "ช่างใหญ่ลบบ้านออกไม่ได้ ต้องแจ้ง IT อย่างเดียว")
 * เลิกใช้ = หายจากรายชื่อและช่องเลือกบ้าน แต่ประวัติอยู่ครบ กดใช้ต่อได้ · ลบจริง = ลบใบงาน/PM/อุปกรณ์ของบ้านไปด้วย
 * ทั้งสองแบบต้องกดยืนยันอีกครั้ง (เดิมปุ่มลบไม่ถามเลย)
 */
export function PropertyArchiveButtons({
  id,
  name,
  archived,
  canArchive,
  canDelete,
  counts,
}: {
  id: string;
  name: string;
  archived: boolean;
  canArchive: boolean;
  canDelete: boolean;
  counts: { workOrders: number; pm: number; assets: number };
}) {
  const tx = useTranslations("maint");
  const [confirm, setConfirm] = useState<"archive" | "delete" | null>(null);

  if (confirm) {
    const isDelete = confirm === "delete";
    return (
      <div className="flex max-w-md flex-col gap-2 rounded-lg border border-(--line) bg-(--bg) p-3 text-sm shadow-sm">
        <p className="font-semibold text-(--ink)">{isDelete ? tx("m793", { p0: String(name) }) : tx("m794", { p0: String(name) })}</p>
        {isDelete ? (
          <p className="text-(--danger)">{tx.raw("m795")}{counts.workOrders}{tx.raw("m796")}{counts.pm}{tx.raw("m797")}{counts.assets}{tx.raw("m798")}{canArchive && tx.raw("m799")}
          </p>
        ) : (
          <p className="text-(--ink-soft)">{tx.raw("m800")}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirm(null)}>{tx.raw("m19")}</Button>
          <form action={isDelete ? deletePropertyAction : setPropertyArchivedAction}>
            <input type="hidden" name="id" value={id} />
            {!isDelete && <input type="hidden" name="archived" value="1" />}
            <Button type="submit" size="sm" variant={isDelete ? "danger" : "primary"}>
              {isDelete ? tx.raw("m801") : tx.raw("m802")}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <>
      {canArchive &&
        (archived ? (
          <form action={setPropertyArchivedAction}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="archived" value="0" />
            <Button type="submit" variant="outline" size="sm" className="gap-1">
              <ArchiveRestore className="h-4 w-4" />{tx.raw("m803")}</Button>
          </form>
        ) : (
          <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => setConfirm("archive")}>
            <Archive className="h-4 w-4" />{tx.raw("m804")}</Button>
        ))}
      {canDelete && (
        <Button type="button" variant="ghost" size="sm" className="gap-1" onClick={() => setConfirm("delete")}>
          <Trash2 className="h-4 w-4" />{tx.raw("m805")}</Button>
      )}
    </>
  );
}

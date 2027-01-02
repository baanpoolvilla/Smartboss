import { AppScaffold } from "@/components/module/app-scaffold";
import { readData } from "@/lib/data-api/read";
import { TrashList } from "@/modules/company-files/components/trash-list";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** ถังขยะของโมดูลไฟล์บริษัท — ไฟล์/โฟลเดอร์ที่ถูกลบ (soft-delete) รวมไว้ที่เดียว
 * กู้คืนหรือลบถาวรได้ แบบ recycle bin ของ SharePoint */
export default async function CompanyFilesTrashPage() {
  const tx = await getAreaTx("files-page");
  const _data = await readData("cf.trash");
  const { items } = _data as Exclude<typeof _data, { redirect: unknown }>;
  return (
    <AppScaffold title={tx.raw("k26")} width="max-w-none" backHref="/company-files">
      <p className="text-xs text-(--ink-soft) mb-3">{tx.raw("k27")}</p>
      <TrashList items={items} />
    </AppScaffold>
  );
}

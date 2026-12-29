import { redirect } from "next/navigation";

import { readData } from "@/lib/data-api/read";
import { AppScaffold } from "@/components/module/app-scaffold";
import { PlaceManager } from "@/modules/daily_worker/components/place-manager";
import { getAreaTx } from "@/lib/area-tx/server";

export const dynamic = "force-dynamic";

/** จัดการสถานที่ของคนงาน (เช่น พัทยา บางแสน) — เพิ่ม แก้ชื่อ ลบ และเลือกว่าใครอยู่ที่ไหน */
export default async function WorkerPlacesPage() {
  const tx = await getAreaTx("pay-page");
  const _data = await readData("dw.places", {});
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { places, workers } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;
  return (
    <AppScaffold title={tx.raw("k250")} width="max-w-none" backHref="/daily-workers/today">
      {places && workers ? <PlaceManager data={places} workers={workers} /> : <div className="rounded-2xl border border-(--line) bg-(--bg) p-6 text-sm text-(--ink-soft)">{tx.raw("k93")}</div>}
    </AppScaffold>
  );
}

import { readData } from "@/lib/data-api/read";
import { PlaceManager } from "./place-manager";

/** แผงจัดการสถานที่ในหน้าเดิม (30/12/2569 "ให้อยู่ในหน้านี้เลย") — อ่านข้อมูลเฉพาะตอนเปิดแผง */
export async function PlacePanel() {
  const data = await readData("dw.places", {});
  if ("redirect" in data) return null;
  const { places, workers } = data as Exclude<typeof data, { redirect: unknown } | { notFound: unknown }>;
  if (!places || !workers) return null;
  return (
    <div className="rounded-2xl border-2 border-(--brand-navy) bg-(--bg-soft) p-3 sm:p-4" data-testid="place-panel">
      <PlaceManager data={places} workers={workers} />
    </div>
  );
}

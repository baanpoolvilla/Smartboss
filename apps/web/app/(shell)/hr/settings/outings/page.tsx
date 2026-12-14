import { redirect } from "next/navigation";
import { hasPermission, requireOrg } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { DataTable, EmptyState, Pill, SectionCard, Td } from "@/modules/hr/components/ui";
import { HR_PERMS } from "@/modules/hr/permissions";
import { formatDate } from "@/modules/hr/lib/labels";
import { todayIso } from "@/modules/hr/lib/date";
import { ceoTitle } from "@/lib/ceo-title";
import {
  OUTING_AUDIENCE_LABEL,
  canManageOutings,
  listOutings,
  outingTableReady,
} from "@/modules/hr/lib/outing-days";
import { deleteOutingAction } from "./actions";
import { OutingForm } from "./outing-form";

/**
 * วันหยุดพิเศษ ทั้งบริษัท — Boss / ผู้ดูแลระบบสูงสุดตั้งและลบได้ · HR (ตั้งค่าบุคคล) เปิดดูได้อย่างเดียว
 */
export default async function OutingDaysPage() {
  const session = await requireOrg();
  const canManage = canManageOutings(session);
  if (!canManage && !hasPermission(session, HR_PERMS.settingManage)) redirect("/");

  const [ready, outings, ceo] = await Promise.all([
    outingTableReady(session.orgId),
    listOutings(session.orgId),
    ceoTitle(session.orgId),
  ]);
  const today = todayIso();
  const range = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`);
  const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  return (
    <AppScaffold title="วันหยุดพิเศษบริษัท" backHref="/hr/settings" width="max-w-none">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
        <SettingsSubnav active="/hr/settings/outings" />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <SectionCard
            title="เพิ่มวันหยุดพิเศษ"
            description="วันที่ทั้งบริษัทหยุดพร้อมกัน เช่นพาไปเที่ยว ทำบุญ งานเลี้ยง — คนที่ได้หยุดได้ค่าจ้าง ไม่นับขาดงาน และไม่ต้องส่งรายงาน"
          >
            {!ready ? (
              <p className="text-sm text-(--danger)">ระบบยังไม่พร้อม — ต้องอัปเดตฐานข้อมูลระบบบุคคลก่อน</p>
            ) : canManage ? (
              <OutingForm defaultDate={today} />
            ) : (
              <p className="text-sm text-(--ink-soft)">เฉพาะ {ceo} และผู้ดูแลระบบสูงสุดเท่านั้นที่เพิ่มหรือลบวันหยุดพิเศษ ได้</p>
            )}
            <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-(--ink-soft)">
              <li>วันหยุดพิเศษไม่เพิ่มสิทธิ์ Holiday ให้ใคร (ต่างจากเมนูวันหยุดบริษัท)</li>
              <li>คนที่ได้หยุด ไม่ต้องลงเวลา ไม่ถูกนับขาดงาน และไม่ต้องส่งรายงานวันนั้น</li>
              <li>งานและใบแจ้งซ่อมที่ครบกำหนดวันนั้น ยังหักคะแนนตามปกติ — ควรเลื่อนกำหนดส่งก่อน</li>
              <li>รายชื่อคนที่ได้หยุดคิดตอนกดบันทึก — ถ้ามีคนเข้าใหม่หลังจากนั้น ให้ลบแล้วเพิ่มใหม่</li>
            </ul>
          </SectionCard>

          <SectionCard title="รายการวันหยุดพิเศษ">
            {outings.length === 0 ? (
              <EmptyState>ยังไม่มีวันหยุดพิเศษ</EmptyState>
            ) : (
              <DataTable head={canManage ? ["วันที่", "ชื่อ", "ใครได้หยุด", "ตั้งโดย", "ลบ"] : ["วันที่", "ชื่อ", "ใครได้หยุด", "ตั้งโดย"]}>
                {outings.map((o) => (
                  <tr key={o.id} className="hover:bg-(--bg-soft)">
                    <Td className="text-xs">
                      {range(o.startsOn, o.endsOn)}
                      <span className="ml-1 text-(--ink-soft)">({dayCount(o.startsOn, o.endsOn)} วัน)</span>
                      {o.endsOn < today && <span className="ml-1 text-(--ink-soft)">· ผ่านไปแล้ว</span>}
                    </Td>
                    <Td className="font-medium">{o.name}</Td>
                    <Td>
                      <Pill tone="var(--tone-info)">{OUTING_AUDIENCE_LABEL[o.appliesTo]}</Pill>
                      {o.people !== null && (
                        <span className="ml-1 text-xs text-(--ink-soft)">{o.people} คน</span>
                      )}
                    </Td>
                    <Td className="text-xs text-(--ink-soft)">{o.createdBy ?? "—"}</Td>
                    {canManage && (
                      <Td>
                        <form action={deleteOutingAction}>
                          <input type="hidden" name="id" value={o.id} />
                          <Button type="submit" size="sm" variant="danger">
                            ลบ
                          </Button>
                        </form>
                      </Td>
                    )}
                  </tr>
                ))}
              </DataTable>
            )}
          </SectionCard>
        </div>
      </div>
    </AppScaffold>
  );
}

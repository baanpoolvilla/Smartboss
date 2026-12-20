import { redirect } from "next/navigation";
import { isSuperAdmin, requireAuth } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";

import { AppScaffold } from "@/components/module/app-scaffold";
import { SectionCard, inputClass } from "@/modules/admin/components/ui";
import { applyPlatformSettings } from "@/lib/platform-settings";
import { SETTING_DEFS } from "@/lib/platform-settings-keys";
import { savePlatformSettingsAction } from "./actions";

export const dynamic = "force-dynamic";

/** หน้าของผู้ให้บริการระบบ: ปรับค่าที่เกี่ยวกับ TOR โดยไม่ต้องแก้ไฟล์บนเครื่อง */
export default async function PlatformSettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const session = await requireAuth();
  if (!isSuperAdmin(session)) redirect("/");
  const saved = await applyPlatformSettings();
  const { msg } = await searchParams;

  return (
    <AppScaffold title="ตั้งค่าระบบตาม TOR" hideDefaultActions>
      <form action={savePlatformSettingsAction} className="flex max-w-2xl flex-col gap-4">
        {msg && <p role="status" className="rounded-(--radius) border border-(--line) bg-(--bg-soft) p-3 text-sm">{msg.slice(0, 300)}</p>}
        <p className="text-sm text-(--ink-soft)">เว้นว่าง = ใช้ค่าในไฟล์ของเครื่อง/ค่าปกติ · รหัสลับ (key ของ Google, SlipOK) ยังต้องใส่ในไฟล์ env</p>
        <SectionCard title="ค่าที่ปรับได้">
          <div className="flex flex-col gap-4">
            {SETTING_DEFS.map((d) => (
              <label key={d.key} className="flex flex-col gap-1 text-sm">
                <span className="font-semibold text-(--ink)">
                  {d.label} <span className="font-normal text-(--ink-soft)">· TOR แถว {d.tor}</span>
                </span>
                {d.type === "bool" ? (
                  <select name={d.key} defaultValue={saved.get(d.key) ?? ""} className={inputClass}>
                    <option value="">ตามค่าของเครื่อง{process.env[d.key] ? ` (ตอนนี้ ${process.env[d.key] === "1" ? "เปิด" : "ปิด"})` : ""}</option>
                    <option value="1">เปิด</option>
                    <option value="0">ปิด</option>
                  </select>
                ) : (
                  <input
                    name={d.key}
                    type={d.type === "number" ? "number" : "text"}
                    min={d.min}
                    max={d.max}
                    defaultValue={saved.get(d.key) ?? ""}
                    placeholder={process.env[d.key] ? `ตามค่าของเครื่อง: ${process.env[d.key]}` : "ยังไม่ได้ตั้ง"}
                    className={inputClass}
                  />
                )}
                <span className="text-xs text-(--ink-soft)">แนะนำ: {d.advice}</span>
              </label>
            ))}
          </div>
        </SectionCard>
        <SectionCard title="ตั้งจากหน้านี้ไม่ได้">
          <p className="text-sm text-(--ink-soft)">TLS 1.3 (แถว 129) ตั้ง APP_TLS_MIN=tls1.3 ที่ตัวรับ HTTPS บนเครื่อง · สำรองข้อมูลและแจ้งเตือน (แถว 139–145) ตั้งตารางงานบนเครื่อง</p>
        </SectionCard>
        <Button type="submit">บันทึก</Button>
      </form>
    </AppScaffold>
  );
}

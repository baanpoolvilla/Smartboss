import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { Pill } from "@/modules/admin/components/ui";
import { iconByName } from "@/lib/icons";
import { moduleRegistry } from "@/module-registry";
import { WORKERS_MENU_CODE } from "@/modules/daily_worker/permissions";
import { toggleModuleAction } from "../actions";

export default async function AdminModulesPage() {
  const _data = await readData("admin.modules", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { modules } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold title="โมดูล" width="max-w-none">
      <p className="mb-4 text-sm text-(--ink-soft)">
        เปิด/ปิดโมดูลที่บริษัทใช้งาน — ปิดแล้วไอคอนจะหายจากหน้ารวมแอปของทุกคนในบริษัท
      </p>

      <div className="flex flex-col gap-2">
        {modules.map((m) => {
          const manifest = moduleRegistry.find((r) => r.id === m.code);
          const Icon = iconByName(manifest?.icon);
          return (
            <Card key={m.id} className="flex items-center gap-3 p-4">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                style={{ backgroundColor: manifest?.colorBg ?? "#F1F5F9" }}
              >
                <Icon className="h-5 w-5" style={{ color: m.color }} />
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-(--ink)">
                  {m.name}
                </p>
                <p className="truncate text-xs text-(--ink-soft)">
                  {m.installed
                    ? m.enabled
                      ? "เปิดใช้งานอยู่"
                      : "ปิดอยู่"
                    : "ยังไม่พร้อมใช้งาน (อยู่ระหว่างพัฒนา)"}
                </p>
                {m.code === WORKERS_MENU_CODE && (
                  <p className="mt-0.5 text-xs text-(--ink-soft)">
                    {m.activeWorkers > 0
                      ? `ยังมีคนงานอยู่ ${m.activeWorkers} คน จึงปิดไม่ได้ ถ้าไม่ได้จ้างแล้ว กดปุ่ม "เลิกจ้าง" ที่หน้าของคนงานแต่ละคนก่อน`
                      : m.enabled
                        ? "เมนูนี้อยู่ในระบบบุคคล ถ้าบริษัทไม่มีคนงาน ปิดได้เลย เมนูอื่นและข้อมูลเดิมยังอยู่ครบ"
                        : "เมนูนี้อยู่ในระบบบุคคล เปิดเมื่อไหร่ก็ใช้ต่อได้ทันที ข้อมูลเดิมยังอยู่ครบ"}
                  </p>
                )}
              </div>

              {!m.installed ? (
                <Pill color="#9E9E9E">เร็ว ๆ นี้</Pill>
              ) : (
                <>
                  {m.enabled ? (
                    <Pill color="#16A34A">เปิด</Pill>
                  ) : (
                    <Pill color="#9E9E9E">ปิด</Pill>
                  )}
                  <form action={toggleModuleAction}>
                    <input type="hidden" name="moduleId" value={m.id} />
                    <input
                      type="hidden"
                      name="enable"
                      value={m.enabled ? "0" : "1"}
                    />
                    <Button type="submit" size="sm" variant="outline" disabled={m.enabled && m.activeWorkers > 0}>
                      {m.enabled ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                    </Button>
                  </form>
                </>
              )}
            </Card>
          );
        })}
      </div>
    </AppScaffold>
  );
}

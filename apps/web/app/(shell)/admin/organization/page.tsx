import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { billingConfig, isBillableOrg } from "@/lib/billing/rules";
import { requireOrg } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import {
  Field,
  SectionCard,
  inputClass,
} from "@/modules/admin/components/ui";
import { updateCeoTitleAction, updateOrganizationAction } from "../actions";
import { OwnerCard } from "@/modules/admin/components/owner-card";

export default async function AdminOrganizationPage() {
  const session = await requireOrg();
  const _data = await readData("admin.organization", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { org, users, ownership, members, controllers } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const title = await ceoTitle(session.orgId);
  const canClaim = !ownership.owner && (session.roles.includes("CEO") || session.roles.includes("ADMIN"));

  return (
    <AppScaffold title="ข้อมูลบริษัท" width="max-w-none">
      <div className="flex flex-col gap-4">
        {billingConfig() && isBillableOrg(org) && (
          <SectionCard title="ค่าบริการ">
            <Link href="/billing" className="text-sm underline">ดูอายุการใช้งาน / ชำระค่าบริการ</Link>
          </SectionCard>
        )}
        <SectionCard title="เจ้าของบริษัท">
          <OwnerCard
            view={{
              owner: ownership.owner,
              pending: ownership.pending ? { ...ownership.pending, expiresAt: ownership.pending.expiresAt.toISOString() } : null,
            }}
            meId={session.userId}
            members={members}
            canClaim={canClaim}
            controllers={controllers}
          />
        </SectionCard>

        <SectionCard title="ข้อมูลทั่วไป">
          <form action={updateOrganizationAction} className="flex flex-col gap-3">
            <Field label="ชื่อบริษัท *">
              <input
                name="name"
                defaultValue={org.name}
                required
                maxLength={200}
                className={inputClass}
              />
            </Field>
            <div>
              <Button type="submit" size="sm">
                บันทึก
              </Button>
            </div>
          </form>
        </SectionCard>

        {/* ผู้ใช้ 8/11/2569 "เปลี่ยนจาก CEO เป็น Boss" — แสดงแทนคำว่า CEO ทั้งระบบ (ป้าย ข้อความอนุมัติ แจ้งเตือน @แท็ก) */}
        <SectionCard
          title="ชื่อเรียกตำแหน่งสูงสุด"
          description="คำที่ระบบใช้แทน “CEO” ทุกหน้า เช่น “รอ CEO อนุมัติ” → “รอ Boss อนุมัติ” · สิทธิ์ของบทบาทไม่เปลี่ยน"
        >
          <form action={updateCeoTitleAction} className="flex flex-col gap-3">
            <Field label="ชื่อเรียก">
              <input
                name="ceo_title"
                defaultValue={title}
                maxLength={30}
                placeholder="CEO"
                className={inputClass}
              />
            </Field>
            <div>
              <Button type="submit" size="sm">
                บันทึก
              </Button>
            </div>
          </form>
        </SectionCard>

        <SectionCard
          title="ข้อมูลระบบ"
          description="แก้ไขได้จากผู้ดูแลแพลตฟอร์มเท่านั้น"
        >
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">รหัสบริษัท (slug)</dt>
              <dd className="font-mono text-(--ink)">{org.slug}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">แพ็กเกจ</dt>
              <dd className="font-medium text-(--ink)">
                {org.planCode ?? "-"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">สถานะ</dt>
              <dd className="font-medium text-(--ink)">
                {org.isActive ? "ใช้งานอยู่" : "ระงับการใช้งาน"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">จำนวนผู้ใช้</dt>
              <dd className="font-medium text-(--ink)">
                {users.active} / {users.total} คน
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">เปิดใช้เมื่อ</dt>
              <dd className="text-(--ink)">
                {new Intl.DateTimeFormat("th-TH", { dateStyle: "medium" }).format(
                  org.createdAt
                )}
              </dd>
            </div>
          </dl>
        </SectionCard>
      </div>
    </AppScaffold>
  );
}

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
import { getTx } from "@/lib/i18n-server";

export default async function AdminOrganizationPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();
  const _data = await readData("admin.organization", {  });
  if ("redirect" in _data) redirect(_data.redirect as string);
  if ("notFound" in _data) notFound();
  const { org, users, ownership, members, controllers } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const title = await ceoTitle(session.orgId);
  const canClaim = !ownership.owner && (session.roles.includes("CEO") || session.roles.includes("ADMIN"));

  return (
    <AppScaffold title={tx.raw("k811")} width="max-w-none">
      <div className="flex flex-col gap-4">
        {billingConfig() && isBillableOrg(org) && (
          <SectionCard title={tx.raw("k812")}>
            <Link href="/billing" className="text-sm underline">{tx.raw("k813")}</Link>
          </SectionCard>
        )}
        <SectionCard title={tx.raw("k814")}>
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

        <SectionCard title={tx.raw("k815")}>
          <form action={updateOrganizationAction} className="flex flex-col gap-3">
            <Field label={tx.raw("k816")}>
              <input
                name="name"
                defaultValue={org.name}
                required
                maxLength={200}
                className={inputClass}
              />
            </Field>
            <div>
              <Button type="submit" size="sm">{tx.raw("k533")}</Button>
            </div>
          </form>
        </SectionCard>

        {/* ผู้ใช้ 8/11/2569 "เปลี่ยนจาก CEO เป็น Boss" — แสดงแทนคำว่า CEO ทั้งระบบ (ป้าย ข้อความอนุมัติ แจ้งเตือน @แท็ก) */}
        <SectionCard
          title={tx.raw("k817")}
          description={tx.raw("k818")}
        >
          <form action={updateCeoTitleAction} className="flex flex-col gap-3">
            <Field label={tx.raw("k819")}>
              <input
                name="ceo_title"
                defaultValue={title}
                maxLength={30}
                placeholder="CEO"
                className={inputClass}
              />
            </Field>
            <div>
              <Button type="submit" size="sm">{tx.raw("k533")}</Button>
            </div>
          </form>
        </SectionCard>

        <SectionCard
          title={tx.raw("k820")}
          description={tx.raw("k821")}
        >
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">{tx.raw("k822")}</dt>
              <dd className="font-mono text-(--ink)">{org.slug}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">{tx.raw("k766")}</dt>
              <dd className="font-medium text-(--ink)">
                {org.planCode ?? "-"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">{tx.raw("k72")}</dt>
              <dd className="font-medium text-(--ink)">
                {org.isActive ? tx.raw("k823") : tx.raw("k824")}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">{tx.raw("k825")}</dt>
              <dd className="font-medium text-(--ink)">
                {users.active} / {users.total}{tx.raw("k57")}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-(--ink-soft)">{tx.raw("k826")}</dt>
              <dd className="text-(--ink)">
                {new Intl.DateTimeFormat(tx.en ? "en-GB" : "th-TH", { dateStyle: "medium" }).format(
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

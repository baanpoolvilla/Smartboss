import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { requireOrg, isSuperAdmin } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { Field, inputClass, selectClass } from "@/modules/admin/components/ui";
import { createUserAction } from "../../actions";
import { PasswordInput } from "@/components/password-input";

export default async function NewUserPage({
  searchParams,
}: {
  /** name/role — มาจากรายชื่อ "ยังไม่มีในระบบ" (ชื่อที่พิมพ์ไว้ในใบ OT/เบิก) กรอกไว้ให้ก่อน · role=WORKER = คนงาน */
  searchParams: Promise<{ orgId?: string; name?: string; role?: string }>;
}) {
  const session = await requireOrg();

  const { orgId: requestedOrgId, name: preName, role: preRole } = await searchParams;  const _data = await readData("admin.usersNew", { requestedOrgId });
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { organizations, targetOrgId, roles, departments, passwordMinLength } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;


  const superAdmin = isSuperAdmin(session);
  const preRoleId = preRole ? (roles.find((r) => r.code === preRole)?.id ?? "") : "";
  const targetOrgName = organizations.find((o) => o.id === targetOrgId)?.name ?? null;

  return (
    <AppScaffold title="เพิ่มผู้ใช้งาน" width="max-w-none" backHref="/admin/users">
      {superAdmin && (
        /*
         * เปลี่ยนบริษัทแล้วต้องโหลดบทบาทของบริษัทนั้นใหม่ จึงส่งเป็น GET ให้หน้า
         * re-render ฝั่งเซิร์ฟเวอร์ แทนที่จะไปถือ state ฝั่ง client
         */
        <Card className="mb-4 p-5">
          <form method="GET" className="flex flex-col gap-3">
            <Field
              label="บริษัทปลายทาง"
              hint="ผู้ใช้ใหม่จะสังกัดบริษัทนี้ และเลือกบทบาทได้เฉพาะของบริษัทนี้"
            >
              <select name="orgId" defaultValue={targetOrgId} className={selectClass}>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.isActive ? "" : " (ปิดใช้งาน)"} — {o.userCount} คน
                  </option>
                ))}
              </select>
            </Field>
            <div>
              <Button type="submit" variant="outline" className="w-full sm:w-48">
                โหลดบทบาทของบริษัทนี้
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-5">
        <form action={createUserAction} className="flex flex-col gap-4">
          {/* ฝั่ง action ตรวจซ้ำว่าคนกดเป็น SUPER_ADMIN จริงก่อนยอมข้ามบริษัท */}
          <input type="hidden" name="orgId" value={targetOrgId} />

          {superAdmin && targetOrgName && (
            <p className="rounded-(--radius) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink-soft)">
              กำลังเพิ่มผู้ใช้เข้าบริษัท{" "}
              <span className="font-semibold text-(--ink)">{targetOrgName}</span>
            </p>
          )}

          <Field label="ชื่อ-นามสกุล *">
            <input name="name" required maxLength={120} defaultValue={(preName ?? "").replace(/\(.*?\)/g, " ").trim().replace(/\s+/g, " ").slice(0, 120)} className={inputClass} />
          </Field>

          <Field label="อีเมล *" hint="ใช้เข้าสู่ระบบ">
            <input
              type="email"
              name="email"
              required
              autoComplete="off"
              className={inputClass}
            />
          </Field>

          <Field label="รหัสผ่านเริ่มต้น *" hint={`อย่างน้อย ${passwordMinLength} ตัวอักษร`}>
            <PasswordInput
              name="password"
              required
              minLength={passwordMinLength}
              autoComplete="new-password"
              className={inputClass}
            />
          </Field>

          <Field label="บทบาท *" hint="สิทธิ์สูงสุดของบริษัทคือ ผู้ดูแลบริษัท (ADMIN)">
            <select name="roleId" required defaultValue={preRoleId} className={selectClass}>
              <option value="" disabled>
                เลือกบทบาท
              </option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </select>
          </Field>

          <Field label="แผนก" hint="ไม่บังคับ — เลือกทีหลังได้ที่หน้าโปรไฟล์ผู้ใช้">
            <select name="departmentId" defaultValue="" className={selectClass}>
              <option value="">ไม่ระบุ</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>

          <div>
            <Button type="submit" className="w-full sm:w-40">
              เพิ่มผู้ใช้
            </Button>
          </div>
        </form>
      </Card>
    </AppScaffold>
  );
}

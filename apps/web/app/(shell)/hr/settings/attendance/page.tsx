import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { SettingsSubnav } from "@/modules/hr/components/design-kit";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  type CheckinPolicyGroup,
  type CheckinPolicyMembership,
  type Company,
  type Employment,
  type Me,
  type Paged,
  type Site,
} from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  Field,
  NotProvisioned,
  Pill,
  SectionCard,
  Td,
  inputClass,
} from "@/modules/hr/components/ui";
import { setCorrectionApprovalsAction } from "../../actions";
import { SiteCreateForm, SiteEditCard } from "./site-forms";
import { AssignPanel, CreatePolicyForm } from "./policy-forms";
import { getTx } from "@/lib/i18n-server";

const METHOD_LABEL: Record<string, string> = {
  MOBILE_PHOTO: "k639",
  FINGERPRINT_DEVICE: "k640",
  WEB: "k641",
  MANUAL: "k642",
};

const PHOTO_LABEL: Record<string, string> = {
  DISABLED: "k643",
  ALWAYS: "k644",
  RANDOM: "k645",
  RISK_BASED: "k646",
};

const RISK_LABEL: Record<string, string> = {
  WARN: "k647",
  REVIEW: "k648",
  REJECT: "k649",
};

/**
 * การลงเวลา — รวม "สถานที่ทำงาน" (เดิม /hr/sites) กับ "นโยบายลงเวลาด้วยมือถือ"
 * (เดิม /hr/checkin-policy) เป็นหน้าเดียว เพราะรัศมีที่ตั้งไว้ที่ตัวสถานที่จะทับ
 * ค่าในนโยบายเสมอ — สองหน้าแยกทำให้มองไม่เห็นความสัมพันธ์นี้
 */
export default async function AttendanceSettingsPage() {
  const tx = await getTx("people.page");
  return (
    <HrPage
      title={tx.raw("k650")}
      backHref="/hr/settings"
      permission={HR_PERMS.settingManage}
      width="max-w-none"
      load={async () => {
        const [sites, companies, groups, memberships, employments, me] = await Promise.all([
          wfFetch<Paged<Site>>("/sites"),
          // คนที่ตั้งค่าได้อาจไม่มีสิทธิ์อ่านทะเบียนนิติบุคคล — ปล่อยให้ 403
          // ล้มทั้งหน้าจะทำให้เข้าหน้านี้ไม่ได้เลย
          wfTry<Paged<Company>>("/companies"),
          wfFetch<{ items: CheckinPolicyGroup[] }>("/attendance-policy-groups"),
          wfFetch<{ items: CheckinPolicyMembership[] }>("/attendance-policy-group-members"),
          wfTry<Paged<Employment>>("/employments"),
          wfTry<Me>("/me"),
        ]);
        const companyId = companies?.items[0]?.id;
        // ปุ่มบันทึกทุกปุ่มในหน้านี้ workforce ขอสิทธิ์ settings.manage — ไม่มีสิทธิ์แล้วกด หน้าจะพังทั้งหน้า
        // (อ่าน /me ไม่ได้ = แสดงฟอร์มตามเดิม ให้เซิร์ฟเวอร์เป็นคนตัดสิน)
        const canEdit = me === null || me.permissions.includes("workforce.settings.manage");

        // companies = null คือไม่มีสิทธิ์อ่าน ไม่ใช่ยังไม่ถูกตั้งต้น — คนละเรื่องกัน
        if (companies !== null && companyId === undefined) {
          return <NotProvisioned what={tx.raw("k651")} />;
        }

        const withoutPin = sites.items.filter(
          (site) => site.latitude === null || site.longitude === null,
        ).length;

        const groupOf = new Map(
          memberships.items.map((m) => [m.employment_id, m.policy_group_id]),
        );
        const active = (employments?.items ?? []).filter((e) => e.terminated_on === null);
        const employees = active.map((employment) => ({
          id: employment.id,
          label: `${employment.employee_code} · ${employment.full_name}`,
          groupId: groupOf.get(employment.id) ?? null,
        }));
        const unassignedCount = employees.filter((e) => e.groupId === null).length;

        /*
         * นับสมาชิกกลุ่มจาก employees ชุดเดียวกับที่ใช้คำนวณ unassignedCount
         * แทนการเชื่อ group.member_count ของ API ตรง ๆ — เดิมสองตัวเลขนี้มาจาก
         * คนละแหล่ง (คนละ query ฝั่ง workforce) แล้วไม่ตรงกันได้ (สเปคข้อ 4.9)
         */
        const memberCountByGroup = new Map<string, number>();
        for (const e of employees) {
          if (e.groupId === null) continue;
          memberCountByGroup.set(e.groupId, (memberCountByGroup.get(e.groupId) ?? 0) + 1);
        }

        const company = companies?.items[0];
        const correctionApprovals = company?.attendance_correction_approvals ?? 1;
        const siteList = sites.items;
        const noSiteWithPin =
          siteList.filter((s) => s.latitude !== null && s.longitude !== null).length === 0;

        return (
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <SettingsSubnav active="/hr/settings/attendance" />
            <div className="flex min-w-0 flex-1 flex-col gap-6">
            {!canEdit && (
              <SectionCard title={tx.raw("siteReadOnlyTitle")}>
                <p className="text-sm text-(--ink-soft)">{tx.raw("siteReadOnlyBody")}</p>
              </SectionCard>
            )}
            <div>
              <h2 className="mb-3 text-sm font-bold text-(--ink)">{tx.raw("k652")}</h2>
              <div className="flex flex-col gap-4">
                <SectionCard
                  title={tx.raw("k653")}
                  description={tx.raw("k654")}
                >
                  <ul className="ml-4 list-disc space-y-1 text-sm text-(--ink-soft)">
                    <li>{tx.raw("k655")}</li>
                    <li>{tx.raw("k656")}<strong className="text-(--ink)">{tx.raw("k657")}</strong>{" "}{tx.raw("k658")}</li>
                    <li>{tx.raw("k659")}</li>
                    <li>{tx.raw("k660")}</li>
                  </ul>
                </SectionCard>

                {canEdit && companyId && (
                  <SectionCard
                    title={tx.raw("k661")}
                    description={tx.raw("k662")}
                  >
                    <SiteCreateForm companyId={companyId} />
                  </SectionCard>
                )}

                <SectionCard
                  title={tx("k663", { p0: String(siteList.length) })}
                  description={
                    withoutPin > 0
                      ? tx("k664", { p0: String(withoutPin) })
                      : undefined
                  }
                >
                  {siteList.length === 0 ? (
                    <EmptyState>{tx.raw("k665")}</EmptyState>
                  ) : (
                    <div className="space-y-3">
                      {siteList.map((site) =>
                        canEdit ? (
                          <SiteEditCard key={site.id} site={site} />
                        ) : (
                          <div key={site.id} className="rounded-(--radius) border border-(--line) p-3 text-sm text-(--ink)">
                            <p className="font-medium">{site.name}</p>
                            <p className="text-(--ink-soft)">
                              {site.latitude === null || site.longitude === null
                                ? tx.raw("siteNoPin")
                                : `${site.latitude}, ${site.longitude}`}
                              {site.radius_m !== null && ` · ${tx("siteRadius", { m: site.radius_m })}`}
                              {site.status !== "ACTIVE" && ` · ${tx.raw("siteOff")}`}
                            </p>
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </SectionCard>
              </div>
            </div>

            <div>
              <h2 className="mb-3 text-sm font-bold text-(--ink)">{tx.raw("k666")}</h2>
              <div className="flex flex-col gap-4">
                <SectionCard
                  title={tx.raw("k653")}
                  description={tx.raw("k667")}
                >
                  <ul className="ml-4 list-disc space-y-1 text-sm text-(--ink-soft)">
                    <li>{tx.raw("k668")}<strong className="text-(--ink)">{tx.raw("k669")}</strong>{" "}{tx.raw("k670")}</li>
                    <li>{tx.raw("k671")}<strong className="text-(--ink)">{tx.raw("k672")}</strong>{tx.raw("k673")}</li>
                    <li>{tx.raw("k674")}</li>
                  </ul>
                </SectionCard>

                {noSiteWithPin && (
                  <SectionCard title={tx.raw("k675")}>
                    <p className="text-sm text-(--ink-soft)">{tx.raw("k676")}</p>
                  </SectionCard>
                )}

                <SectionCard
                  title={tx("k677", { p0: String(groups.items.length) })}
                  description={
                    groups.items.length > 0 &&
                    groups.items.every((g) => (memberCountByGroup.get(g.id) ?? 0) === 0)
                      ? tx.raw("k678")
                      : undefined
                  }
                >
                  {groups.items.length === 0 ? (
                    <EmptyState>{tx.raw("k679")}</EmptyState>
                  ) : (
                    <DataTable
                      head={[
                        tx.raw("k680"),
                        tx.raw("k681"),
                        tx.raw("k682"),
                        tx.raw("k683"),
                        tx.raw("k684"),
                        tx.raw("k685"),
                        tx.raw("k686"),
                      ]}
                    >
                      {groups.items.map((group) => (
                        <tr key={group.id}>
                          <Td>
                            <span className="font-medium">{group.name}</span>
                            <span className="ml-2 font-mono text-[11px] text-(--ink-soft)">
                              {group.code}
                            </span>
                          </Td>
                          <Td>
                            <span className="flex flex-wrap gap-1">
                              {group.allowed_methods.map((method) => (
                                <Pill key={method}>{METHOD_LABEL[method] ? tx.raw(METHOD_LABEL[method]!) : method}</Pill>
                              ))}
                            </span>
                          </Td>
                          <Td>{PHOTO_LABEL[group.photo_required] ? tx.raw(PHOTO_LABEL[group.photo_required]!) : group.photo_required}</Td>
                          <Td>
                            {group.location_required
                              ? tx("k687", { p0: String(group.radius_m) })
                              : tx.raw("k688")}
                          </Td>
                          {/*
                            ปกติเป็น "ทุกสถานที่" ทุกกลุ่ม — คอลัมน์นี้เหลือไว้เพราะ
                            ยังมีทางที่กลุ่มถูกจำกัดไซต์ได้ (ยิง API ตรง) แล้วถ้าไม่
                            แสดงตรงนี้ จะไม่มีอะไรบอกเลยว่าทำไมบางที่ลงเวลาไม่ผ่าน
                          */}
                          <Td>
                            {group.allowed_site_ids.length === 0 ? (
                              tx.raw("k689")
                            ) : (
                              <span className="flex flex-wrap items-center gap-1">
                                {siteList
                                  .filter((site) => group.allowed_site_ids.includes(site.id))
                                  .map((site) => (
                                    <Pill key={site.id}>{site.name}</Pill>
                                  ))}
                                <span className="text-[11px] text-(--tone-warn)">{tx.raw("k690")}</span>
                              </span>
                            )}
                          </Td>
                          <Td>{RISK_LABEL[group.risk_action] ? tx.raw(RISK_LABEL[group.risk_action]!) : group.risk_action}</Td>
                          <Td align="right">
                            {(() => {
                              const count = memberCountByGroup.get(group.id) ?? 0;
                              return count === 0 ? (
                                <span className="text-(--tone-warn)">0</span>
                              ) : (
                                count
                              );
                            })()}
                          </Td>
                        </tr>
                      ))}
                    </DataTable>
                  )}
                </SectionCard>

                {canEdit && (
                  <SectionCard
                    title={tx.raw("k691")}
                    description={tx("k692", { p0: String(employees.length), p1: String(unassignedCount) })}
                  >
                    <AssignPanel
                      groups={groups.items}
                      employees={employees}
                      unassignedCount={unassignedCount}
                    />
                  </SectionCard>
                )}

                {canEdit && companyId && (
                  <SectionCard
                    title={tx.raw("k693")}
                    description={tx.raw("k694")}
                  >
                    <CreatePolicyForm companyId={companyId} />
                  </SectionCard>
                )}

                {groups.items.length > 0 && (
                  <p className="text-xs text-(--ink-soft)">{tx.raw("k695")}</p>
                )}
              </div>
            </div>

            {canEdit && company && (
              <div>
                <h2 className="mb-3 text-sm font-bold text-(--ink)">{tx.raw("k696")}</h2>
                <SectionCard
                  title={tx.raw("k697")}
                  description={tx.raw("k698")}
                >
                  <form
                    action={setCorrectionApprovalsAction}
                    className="flex flex-wrap items-end gap-3"
                  >
                    <input type="hidden" name="company_id" value={company.id} />
                    <Field label={tx.raw("k699")}>
                      <select
                        name="approvals"
                        defaultValue={String(correctionApprovals)}
                        className={inputClass}
                      >
                        <option value="1">{tx.raw("k700")}</option>
                        <option value="2">{tx.raw("k701")}</option>
                      </select>
                    </Field>
                    <Button type="submit">{tx.raw("k533")}</Button>
                  </form>
                  <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k702")}</p>
                </SectionCard>
              </div>
            )}
            </div>
          </div>
        );
      }}
    />
  );
}

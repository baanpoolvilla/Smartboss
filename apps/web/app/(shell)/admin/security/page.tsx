import { ceoTitle } from "@/lib/data-api/remote";
import { readData } from "@/lib/data-api/read";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { requireOrg } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { AppScaffold } from "@/components/module/app-scaffold";
import { Field, SectionCard, inputClass } from "@/modules/admin/components/ui";
import { IDLE_LOGOUT_LIMITS, SECURITY_DEFAULTS, SECURITY_LIMITS, ipAllowed } from "@/lib/security-settings";

const checkRow = "flex items-start gap-3 rounded-lg border border-(--line) p-3 text-sm text-(--ink)";
import { saveSecuritySettingsAction } from "../actions";
import { getTx } from "@/lib/i18n-server";

const checkBox = "mt-0.5 h-5 w-5 shrink-0 accent-(--brand-navy)";

/**
 * คำอธิบายของสวิตช์แต่ละตัว แบบหัวข้อคงที่ — เปิดแล้วเกิดอะไร / ระวัง / ยกเลิก
 * (ผู้ใช้ 11/11/2569 "มีไว้ก็ได้แต่อยากให้อธิบายให้ชัดเจน" — เดิมเป็นย่อหน้าเดียวคั่นด้วยจุด อ่านยาก)
 */
function Explain({ rows }: { rows: [label: string, text: React.ReactNode][] }) {
  return (
    <dl className="mt-3 grid gap-x-4 gap-y-2 rounded-lg bg-(--bg-soft) p-3 text-sm sm:grid-cols-[7.5rem_1fr]">
      {rows.map(([label, text]) => (
        <div key={label} className="sm:contents">
          <dt className="font-semibold text-(--ink)">{label}</dt>
          <dd className="text-(--ink-soft)">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * ตั้งค่าความปลอดภัยตอนเข้าสู่ระบบ
 *
 * เดิมเป็นค่าตายในโค้ด บังคับให้ทุกบริษัทใช้เกณฑ์เดียวกัน — ใช้ไม่ได้จริง
 * เพราะบริบทต่างกันมาก สำนักงานที่ทุกคนมีเครื่องของตัวเองควรเข้มกว่านี้
 * ส่วนโรงงานที่ใช้เครื่องร่วมกันทั้งกะ การล็อก 15 นาทีเท่ากับหยุดงานทั้งกะ
 *
 * บริษัทที่ยังไม่เคยตั้ง จะเห็นค่าเริ่มต้นกรอกไว้ให้ กดบันทึกครั้งแรกจึงเกิดแถวจริง
 */
export const dynamic = "force-dynamic";

export default async function SecuritySettingsPage() {
  const tx = await getTx("people.page");
  const session = await requireOrg();

  const _data = await readData("admin.security");
  if ("redirect" in _data) redirect(_data.redirect as string);
  const { s, roles, roleStatsList } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;
  const roleStats = new Map<string, { total: number; ready: number }>(roleStatsList);
  const [boss, hdrs] = await Promise.all([ceoTitle(), headers()]);
  const usedRoles = roles.filter((r) => r.code !== "SUPER_ADMIN" && (roleStats.get(r.code)?.total ?? 0) > 0);
  const myIp = (hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || hdrs.get("x-real-ip") || "").replace(/^::ffff:/, "");
  const myIpBlocked = s.salaryAllowedIps.length > 0 && !ipAllowed(s.salaryAllowedIps, myIp);

  return (
    <AppScaffold title={tx.raw("k831")} width="max-w-none" backHref="/admin">
      <form action={saveSecuritySettingsAction} className="flex flex-col gap-4">
        <Card className="p-4">
          <p className="text-sm font-semibold text-(--ink)">{tx.raw("k832")}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-(--ink-soft)">
            <li>{tx.raw("k833")}</li>
            <li>{tx.raw("k834")}<strong className="text-(--ink)">{tx.raw("k835")}</strong>{" "}{tx.raw("k836")}</li>
            <li>{tx.raw("k837")}</li>
            <li>{tx.raw("k838")}</li>
          </ul>
        </Card>

        <SectionCard
          title={tx.raw("k839")}
          description={tx.raw("k840")}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={tx.raw("k841")}
              hint={tx("k842", { p0: String(SECURITY_DEFAULTS.maxFailedLogins), p1: String(SECURITY_LIMITS.maxFailedLogins.min), p2: String(SECURITY_LIMITS.maxFailedLogins.max) })}
            >
              <input
                type="number"
                name="maxFailedLogins"
                defaultValue={s.maxFailedLogins}
                min={SECURITY_LIMITS.maxFailedLogins.min}
                max={SECURITY_LIMITS.maxFailedLogins.max}
                required
                className={inputClass}
              />
            </Field>
            <Field
              label={tx.raw("k843")}
              hint={tx("k842", { p0: String(SECURITY_DEFAULTS.lockMinutes), p1: String(SECURITY_LIMITS.lockMinutes.min), p2: String(SECURITY_LIMITS.lockMinutes.max) })}
            >
              <input
                type="number"
                name="lockMinutes"
                defaultValue={s.lockMinutes}
                min={SECURITY_LIMITS.lockMinutes.min}
                max={SECURITY_LIMITS.lockMinutes.max}
                required
                className={inputClass}
              />
            </Field>
          </div>
          <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k844")}</p>
        </SectionCard>

        <SectionCard
          title={tx.raw("k845")}
          description={tx.raw("k846")}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={tx.raw("k847")}
              hint={tx("k842", { p0: String(SECURITY_DEFAULTS.passwordMinLength), p1: String(SECURITY_LIMITS.passwordMinLength.min), p2: String(SECURITY_LIMITS.passwordMinLength.max) })}
            >
              <input
                type="number"
                name="passwordMinLength"
                defaultValue={s.passwordMinLength}
                min={SECURITY_LIMITS.passwordMinLength.min}
                max={SECURITY_LIMITS.passwordMinLength.max}
                required
                className={inputClass}
              />
            </Field>
          </div>
          <p className="mt-3 text-xs text-(--ink-soft)">{tx.raw("k848")}</p>
        </SectionCard>

        <SectionCard
          title={tx.raw("k8")}
          description={tx.raw("k849")}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {usedRoles.map((r) => {
              const st = roleStats.get(r.code) ?? { total: 0, ready: 0 };
              return (
                <label key={r.code} className={checkRow}>
                  <input
                    type="checkbox"
                    name="twoFactorRoles"
                    value={r.code}
                    defaultChecked={s.twoFactorRoles.includes(r.code)}
                    className={checkBox}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{r.code === "CEO" ? boss : r.name}</span>
                    <span className="block text-xs text-(--ink-soft)">
                      {st.total}{tx.raw("k850")}{st.ready}{tx.raw("k851")}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <Explain
            rows={[
              [tx.raw("k852"), tx.raw("k853")],
              [tx.raw("k854"), tx.raw("k855")],
              [tx.raw("k856"), tx.raw("k857")],
              [
                tx.raw("k858"),
                <>{tx.raw("k859")}{" "}
                  <strong className="text-(--ink)">{tx.raw("k860")}</strong>
                </>,
              ],
              [tx.raw("k861"), tx.raw("k862")],
              [tx.raw("k863"), tx.raw("k864")],
            ]}
          />
        </SectionCard>

        <SectionCard
          title={tx.raw("k865")}
          description={tx.raw("k866")}
        >
          <div className="grid gap-3">
            <label className={checkRow}>
              <input type="checkbox" name="requireCurrentPassword" defaultChecked={s.requireCurrentPassword} className={checkBox} />
              <span>
                <span className="block font-medium">{tx.raw("k867")}</span>
                <span className="mt-1 block text-xs text-(--ink-soft)">
                  <strong className="text-(--ink)">{tx.raw("k868")}</strong>{tx.raw("k869")}</span>
                <span className="block text-xs text-(--ink-soft)">
                  <strong className="text-(--ink)">{tx.raw("k870")}</strong>{tx.raw("k871")}</span>
              </span>
            </label>
            <label className={checkRow}>
              <input type="checkbox" name="notifyNewDevice" defaultChecked={s.notifyNewDevice} className={checkBox} />
              <span>
                <span className="block font-medium">{tx.raw("k872")}</span>
                <span className="mt-1 block text-xs text-(--ink-soft)">
                  <strong className="text-(--ink)">{tx.raw("k868")}</strong>{tx.raw("k873")}</span>
                <span className="block text-xs text-(--ink-soft)">
                  <strong className="text-(--ink)">{tx.raw("k874")}</strong>{tx.raw("k875")}</span>
              </span>
            </label>
            <Field
              label={tx.raw("k876")}
              hint={tx("k877", { p0: String(IDLE_LOGOUT_LIMITS.min), p1: String(IDLE_LOGOUT_LIMITS.max) })}
            >
              <input
                type="number"
                name="idleLogoutMinutes"
                defaultValue={s.idleLogoutMinutes}
                min={0}
                max={IDLE_LOGOUT_LIMITS.max}
                inputMode="numeric"
                className={`${inputClass} sm:w-40`}
              />
            </Field>
            <Explain
              rows={[
                [tx.raw("k878"), tx.raw("k879")],
                [tx.raw("k880"), tx.raw("k881")],
                [tx.raw("k882"), tx.raw("k883")],
                [tx.raw("k884"), tx.raw("k885")],
                [tx.raw("k886"), tx.raw("k887")],
              ]}
            />
          </div>
        </SectionCard>

        <SectionCard
          title={tx.raw("k888")}
          description={tx.raw("k889")}
        >
          <Field
            label={tx.raw("k890")}
            hint={tx.raw("k891")}
          >
            <textarea
              name="salaryAllowedIps"
              defaultValue={s.salaryAllowedIps.join("\n")}
              rows={3}
              spellCheck={false}
              placeholder={tx.raw("k892")}
              className={`${inputClass} h-auto py-2 font-mono`}
            />
          </Field>
          <p className="mt-2 text-sm text-(--ink)">{tx.raw("k893")}<strong className="font-mono">{myIp || tx.raw("k894")}</strong>
            <span className="text-xs text-(--ink-soft)">{tx.raw("k895")}</span>
          </p>
          <Explain
            rows={[
              [tx.raw("k896"), tx.raw("k897")],
              [tx.raw("k898"), tx.raw("k899")],
              [tx.raw("k900"), tx.raw("k901")],
              [
                tx.raw("k902"),
                <>{tx.raw("k903")}<strong className="text-(--ink)">{tx.raw("k904")}</strong>{tx.raw("k905")}</>,
              ],
              [tx.raw("k906"), tx.raw("k907")],
            ]}
          />
          {myIpBlocked && (
            <p role="alert" className="mt-2 rounded-(--radius) border border-(--tone-warn) p-2 text-xs text-(--ink)">{tx.raw("k908")}</p>
          )}
        </SectionCard>

        <Card className="p-4">
          <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("k909")}</p>
          <Button type="submit" className="w-full sm:w-40">{tx.raw("k910")}</Button>
        </Card>
      </form>
    </AppScaffold>
  );
}

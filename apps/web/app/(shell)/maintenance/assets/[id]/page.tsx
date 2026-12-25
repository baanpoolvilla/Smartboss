import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { PmDeleteButton } from "@/modules/maintenance/components/pm-delete-button";
import { AssigneeAndCc } from "@/modules/maintenance/components/multi-picker";
import { readChecklistTemplate } from "@/modules/maintenance/lib/work-order-checklist";
import { PmRulesNote } from "@/modules/maintenance/components/pm-rules-note";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import {
  Pencil,
  Plus,
  ShieldCheck,
  ShieldAlert,
  CalendarClock,
  ClipboardList,
} from "lucide-react";
import { requireOrg, hasPermission, canViewAll } from "@smartboss/auth";
import { canEditDueDate } from "@/modules/maintenance/lib/due-request-access";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { freqLabel, PM_FREQUENCIES } from "@/modules/maintenance/lib/pm-schedule";
import { toDateInput } from "@/modules/maintenance/lib/format";
import { updateAssetAction, deleteAssetAction } from "../actions";
import { deletePmAction, updatePmAction } from "../../pm/actions";
import { AppScaffold } from "@/modules/maintenance/components/app-scaffold";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";

function fmtDate(d: Date | null | undefined, en = false): string {
  if (!d) return "-";
  return new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", { dateStyle: "medium" }).format(d);
}
function dateInput(d: Date | null | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-(--ink-soft)">{label}</span>
      <span className="text-right font-medium text-(--ink)">{value}</span>
    </div>
  );
}

export default async function AssetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  const { id } = await params;
  const session = await requireOrg();
  const data = await readData("maintenance.asset", { id });
  if ("redirect" in data) redirect(data.redirect as string);
  if ("notFound" in data) notFound();
  const { asset, canManage, canManagePm, perf, property, lastMap, schedules, users, today, pendingWos, pending, hiddenRoundPms, warrantyExpired } = data as Exclude<typeof data, { redirect: unknown } | { notFound: unknown }>;

  const openWosOf = (pid: string) =>
    pendingWos
      .filter((w) => w.pmScheduleId === pid || w.pmScheduleIds.includes(pid))
      .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity));

  return (
    <AppScaffold
      title={asset.name}
      width="max-w-none"
      backHref={
        property ? `/maintenance/properties/${property.id}` : "/maintenance/assets"
      }
    >
      <header className="mb-4 flex items-start justify-end gap-3">
        {canManage && (
          <form action={deleteAssetAction}>
            <input type="hidden" name="id" value={id} />
            <input
              type="hidden"
              name="back"
              value={property ? `/maintenance/properties/${property.id}` : "/maintenance/assets"}
            />
            <Button type="submit" variant="ghost" size="sm">{tx.raw("m676")}</Button>
          </form>
        )}
      </header>

      {asset.imageUrl && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={asset.imageUrl}
          alt={asset.name}
          className="mb-4 h-[200px] w-full rounded-xl object-cover"
        />
      )}

      <Card className="mb-4 p-5">
        <h2 className="mb-2 text-sm font-semibold text-(--ink)">{tx.raw("m677")}</h2>
        <InfoRow label={tx.raw("m192")} value={property?.name ?? "-"} />
        <InfoRow label={tx.raw("m678")} value={asset.category || "-"} />
        <InfoRow label={tx.raw("m679")} value={asset.brand || "-"} />
        <InfoRow label={tx.raw("m680")} value={asset.model || "-"} />
        <InfoRow label={tx.raw("m681")} value={fmtDate(asset.installDate, tx.en)} />
        <div className="flex justify-between gap-4 py-1.5 text-sm">
          <span className="text-(--ink-soft)">{tx.raw("m682")}</span>
          <span
            className="inline-flex items-center gap-1 text-right font-medium"
            style={{ color: warrantyExpired ? "#DC2626" : "var(--ink)" }}
          >
            {asset.warrantyExpiry ? (
              <>
                {warrantyExpired ? (
                  <ShieldAlert className="h-4 w-4" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                {fmtDate(asset.warrantyExpiry, tx.en)}
                {warrantyExpired ? tx.raw("m683") : ""}
              </>
            ) : (
              "-"
            )}
          </span>
        </div>
        {asset.notes && <InfoRow label={tx.raw("m538")} value={asset.notes} />}
        <InfoRow label={tx.raw("m684")} value={fmtDate(lastMap[id], tx.en)} />
      </Card>

      {canManage && (
        <details className="mb-6">
          <summary className="mb-2 inline-flex cursor-pointer items-center gap-1 text-sm text-(--brand-green)">
            <Pencil className="h-4 w-4" />{tx.raw("m685")}</summary>
          <Card className="p-4">
            <PasteDropFiles label={tx.raw("m2")}>
            <form
              action={updateAssetAction.bind(null, id)}
              className="flex flex-col gap-3"
            >
              <Input name="name" defaultValue={asset.name} required />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input name="category" defaultValue={asset.category ?? ""} placeholder={tx.raw("m678")} />
                <Input name="brand" defaultValue={asset.brand ?? ""} placeholder={tx.raw("m679")} />
                <Input name="model" defaultValue={asset.model ?? ""} placeholder={tx.raw("m680")} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="text-xs text-(--ink-soft)">
                  <div className="mb-1">{tx.raw("m681")}</div>
                  <FormDateField name="installDate" defaultValue={dateInput(asset.installDate)} clearable startYear={2000} label={tx.raw("m681")} />
                </div>
                <div className="text-xs text-(--ink-soft)">
                  <div className="mb-1">{tx.raw("m686")}</div>
                  <FormDateField name="warrantyExpiry" defaultValue={dateInput(asset.warrantyExpiry)} clearable startYear={2000} label={tx.raw("m686")} />
                </div>
              </div>
              <Input name="notes" defaultValue={asset.notes ?? ""} placeholder={tx.raw("m538")} />
              <label className="flex flex-col gap-1.5">
                <span className="text-xs text-(--ink-soft)">{tx.raw("m687")}</span>
                <input
                  type="file"
                  name="image"
                  accept="image/*"
                  className="text-sm text-(--ink) file:mr-3 file:rounded-(--radius) file:border file:border-(--line) file:bg-(--bg-soft) file:px-3 file:py-1.5 file:text-sm"
                />
              </label>
              <Button type="submit" className="sm:w-40">{tx.raw("m300")}</Button>
            </form>
            </PasteDropFiles>
          </Card>
        </details>
      )}

      <PmRulesNote points={perf.rulePoints.pm_missed} leadDays={perf.pmLeadDays} className="mb-3" />
      {/* แผน PM ของอุปกรณ์นี้ */}
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-base font-semibold text-(--ink)">{tx.raw("m688")}{schedules.length})
        </h2>
        {canManagePm && (
          <Link
            href={`/maintenance/pm/new?assetId=${id}&propertyId=${asset.propertyId}`}
          >
            <Button
              type="button"
              size="sm"
              className="gap-1 bg-[#CCFBF1] text-[#0F766E] hover:brightness-95"
            >
              <Plus className="h-4 w-4" />{tx.raw("m689")}</Button>
          </Link>
        )}
      </div>
      {schedules.length === 0 ? (
        <Card className="p-8 text-center text-sm text-(--ink-soft)">
          <CalendarClock className="mx-auto mb-2 h-12 w-12 opacity-40" />{tx.raw("m690")}</Card>
      ) : (
        <div className="flex flex-col gap-2">
          {schedules.map((s) => {
            const left = Math.round(
              (new Date(s.nextDueDate).setHours(0, 0, 0, 0) -
                new Date().setHours(0, 0, 0, 0)) /
                86_400_000
            );
            const overdue = left < 0;
            const dueSoon = left >= 0 && left <= 7;
            const color = overdue ? "#DC2626" : dueSoon ? "#EA580C" : "#0D9488";
            const statusText = overdue
              ? tx("m421", { p0: String(-left) })
              : tx("m691", { p0: String(left) });
            const openWo = pending.get(s.id);
            const openWos = openWosOf(s.id);
            const firstDue = openWos[0]?.dueDate ?? null;
            // มีใบงานแล้ว: ป้ายขวาบอก "สร้างใบงานแล้ว · รอปิดงาน" (กรมท่า) แทนป้ายนับวัน — ผู้ดูแลบ้านเห็นป้ายแดง
            // "เกินกำหนด" ทั้งที่สร้างใบไปแล้วจะงง (ผู้ใช้ 3/11/2569) · ส่วนเลยกำหนดย้ายไปบอกในแถวใบงาน
            const pillColor = openWo ? "var(--brand-navy)" : color;
            return (
              <Card key={s.id} className="p-3">
                <div className="flex items-start gap-3">
                  <CalendarClock
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: pillColor }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-(--ink)">
                      {s.title}
                    </p>
                    <p className="truncate text-xs text-(--ink-soft)">{tx.raw("m692")}{labelIn(en, freqLabel(s.frequency))}{tx.raw("m693")}{" "}
                      {fmtDate(firstDue ?? s.nextDueDate, tx.en)}
                      {firstDue && tx("m694", { p0: String(fmtDate(s.nextDueDate, tx.en)) })}
                    </p>
                  </div>
                  <span
                    className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold"
                    style={
                      openWo
                        ? { color: "var(--brand-navy)", backgroundColor: "color-mix(in srgb, var(--brand-navy) 10%, transparent)" }
                        : { color, backgroundColor: `${color}1a` }
                    }
                  >
                    {openWo ? tx.raw("m695") : statusText}
                  </span>
                </div>
                {openWos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {openWos.map((w) => {
                      const lateDays = w.dueDate
                        ? Math.floor((Date.now() - w.dueDate.getTime()) / 86_400_000) + 1
                        : overdue ? -left : 0;
                      return (
                        <Link
                          key={w.id}
                          href={`/maintenance/work-orders/${w.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-(--bg-soft) px-2.5 py-1 text-xs text-(--ink) hover:underline"
                        >
                          <ClipboardList className="h-3.5 w-3.5 text-(--ink-soft)" />{tx.raw("m696")}{w.code}
                          {w.dueDate && tx("m697", { p0: String(fmtDate(w.dueDate, tx.en)) })} · {w.status === "in_progress" ? tx.raw("m698") : tx.raw("m699")}
                          {lateDays > 0 && <span className="text-[#DC2626]">{tx.raw("m700")}{lateDays}{tx.raw("m490")}</span>}
                          <span className="text-(--ink-soft)">{tx.raw("m701")}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
                {canManagePm && (
                  <PmEditForm
                    s={s}
                    users={users}
                    today={today}
                    openRoundLabels={openWos.filter((w) => w.pmRoundDate).map((w) => fmtDate(w.pmRoundDate, tx.en))}
                    firstOpenRound={[...openWos].filter((w) => w.pmRoundDate).sort((a, b) => a.pmRoundDate!.getTime() - b.pmRoundDate!.getTime())[0]?.pmRoundDate ?? null}
                    canMoveRounds={canEditDueDate({ userId: session.userId, viewAll: canViewAll(session) || hasPermission(session, MAINT_PERMS.pmMoveRounds) }, { createdBy: s.createdBy }) && !hiddenRoundPms.has(s.id)}
                    roundsHidden={hiddenRoundPms.has(s.id)}
                  />
                )}
                {canManagePm && (
                  <div className="mt-2 flex items-center gap-2">
                    {!openWo && (
                    <Link
                      href={`/maintenance/work-orders/new?pmScheduleId=${s.id}&assetId=${id}&propertyId=${s.propertyId}&title=${encodeURIComponent(s.title)}`}
                    >
                      <Button type="button" size="sm" variant="outline" className="gap-1">
                        <Plus className="h-3.5 w-3.5" />{tx.raw("m428")}</Button>
                    </Link>
                    )}
                    <div className="ml-auto">
                      <PmDeleteButton id={s.id} title={s.title} openRounds={openWos.length} action={deletePmAction} />
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </AppScaffold>
  );
}

const fieldClass = "h-10 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-sm text-(--ink)";

/**
 * แก้แผน PM ตรงหน้าอุปกรณ์ (ผู้ใช้ 3/11/2569 "อยากให้แก้ไขตั้งค่าตรงนี้ได้") — ช่องเดียวกับ "แก้ไข PM"
 * บนปฏิทิน PM ส่งเข้า updatePmAction ตัวเดิม (กติกาเดิมทั้งหมด: วันย้อนหลังไม่ได้, ต้องมีผู้รับผิดชอบ,
 * originalNextDueDate กันวันเก่าทับ)
 */
async function PmEditForm({
  s,
  users,
  today,
  openRoundLabels,
  firstOpenRound,
  canMoveRounds,
  roundsHidden = false,
}: {
  s: { id: string; title: string; frequency: string; nextDueDate: Date; assignedTo: string | null; groupMemberIds: string[]; completionRule: string | null; checklist: unknown; requiresExpense: boolean; description: string | null };
  users: { id: string; name: string }[];
  today: string;
  openRoundLabels: string[];
  firstOpenRound: Date | null;
  canMoveRounds: boolean;
  roundsHidden?: boolean;
}) {
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  // มีใบเปิดอยู่ ช่องนี้คือวันครบกำหนดของใบนั้น ไม่ใช่รอบถัดไปที่ยังไม่เปิด
  const due = toDateInput(firstOpenRound ?? s.nextDueDate);
  const locked = !!firstOpenRound && !canMoveRounds;
  return (
    <details className="mt-2">
      <summary className="inline-flex cursor-pointer items-center gap-1 text-xs text-(--brand-green)">
        <Pencil className="h-3.5 w-3.5" />{tx.raw("m702")}</summary>
      <form action={updatePmAction} className="mt-2 grid grid-cols-1 gap-3 rounded-(--radius) border border-(--line) p-3 sm:grid-cols-2">
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="originalNextDueDate" value={due} />
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft) sm:col-span-2">{tx.raw("m409")}<input name="title" defaultValue={s.title} required className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m410")}<select name="frequency" defaultValue={s.frequency} className={fieldClass}>
            {PM_FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>{labelIn(en, f.label)}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1 text-xs text-(--ink-soft)">
          {firstOpenRound ? tx.raw("m411") : tx.raw("m412")}
          <FormDateField name="nextDueDate" defaultValue={due} minDate={due < today ? due : today} disabled={locked} label={tx.raw("m413")} />
          {openRoundLabels.length > 0 && (
            <span data-testid="pm-open-rounds-hint">{locked && roundsHidden ? tx("m415", { p0: String(openRoundLabels.join(", ")) }) : locked ? tx("m416", { p0: String(openRoundLabels.join(", ")) }) : tx("m414", { p0: String(openRoundLabels.join(", ")) })}</span>
          )}
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2" data-testid="pm-team">
          <AssigneeAndCc
            users={users.map((u) => ({ id: u.id, label: u.name }))}
            defaultAssignee={s.assignedTo ?? ""}
            defaultMembers={s.groupMemberIds}
            defaultRule={s.completionRule ?? "all"}
            defaultChecklist={readChecklistTemplate(s.checklist)}
            withMemberDue={false}
            withChecklist
          />
          <span className="text-[11px] text-(--ink-soft)">{tx.raw("m417")}</span>
        </div>
        <label className="flex items-start gap-2.5 rounded-(--radius) border border-(--line) p-2.5 sm:col-span-2">
          <input type="checkbox" name="noExpense" value="1" defaultChecked={!s.requiresExpense} className="mt-0.5 h-4 w-4" />
          <span>
            <span className="block text-sm font-medium text-(--ink)">{tx.raw("m418")}</span>
            <span className="block text-xs text-(--ink-soft)">{tx.raw("m419")}</span>
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs text-(--ink-soft) sm:col-span-2">{tx.raw("m5")}<textarea name="description" rows={2} defaultValue={s.description ?? ""} className="w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 py-2 text-sm text-(--ink)" />
        </label>
        <Button type="submit" size="sm" className="sm:w-32">{tx.raw("m300")}</Button>
      </form>
    </details>
  );
}

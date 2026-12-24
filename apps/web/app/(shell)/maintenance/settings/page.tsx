import Link from "next/link";
import { redirect } from "next/navigation";
import { readData } from "@/lib/data-api/read";
import { ExternalLink, FileText, MessageSquare } from "lucide-react";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import {
  AppScaffold,
  AppBarLink,
} from "@/modules/maintenance/components/app-scaffold";
import { savePoInspectAction, savePoTasksAction, saveCloserSettleAction, saveExpenseSimpleFormAction, saveLineConfigAction, savePmReviewAction, saveWoReviewAction } from "./actions";
import { ExpenseTrackingForm } from "@/modules/maintenance/components/expense-tracking-form";
import { ClipboardCheck, Receipt, ShoppingCart } from "lucide-react";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { getTx } from "@/lib/i18n-server";

export default async function MaintenanceSettingsPage() {
  const tx = await getTx("maint");
  const data = await readData("maintenance.settings", {  });
  if ("redirect" in data) redirect(data.redirect as string);
  const { lineCfg, canSeeUsers, tracking, expenseHolders, holderNames, recorderOptions, todayBkk, pendingCount, reviewOn, pmReviewOn, settleOn, simpleFormOn, poSet, poDays } = data as Exclude<typeof data, { redirect: unknown } | { notFound: unknown }>;


  return (
    <AppScaffold
      title={tx.raw("m909")}
      width="max-w-none"
      actions={
        <AppBarLink href="/maintenance/settings/line-log" label={tx.raw("m910")}>
          <FileText className="h-5 w-5" />
        </AppBarLink>
      }
    >
      {/* ─── ตรวจใบงานก่อนบันทึกค่าใช้จ่าย (10/11/2569 · ค่าตั้งต้นเปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="wo-review-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ClipboardCheck className="h-4 w-4 text-(--brand-green)" />{tx.raw("m911")}</h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m912")}</p>
        <form action={saveWoReviewAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={reviewOn} className="h-4 w-4" data-testid="wo-review-enabled" />{tx.raw("m913")}</label>
          <Button type="submit" className="w-fit">{tx.raw("m300")}</Button>
        </form>
      </Card>

      {/* ─── ใบ PM อัตโนมัติส่งตรวจ (6/12/2569 · ค่าตั้งต้นปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="pm-review-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ClipboardCheck className="h-4 w-4 text-(--brand-green)" />{tx.raw("m914")}</h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m915")}<strong>{tx.raw("m916")}</strong>{tx.raw("m917")}</p>
        <form action={savePmReviewAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={pmReviewOn} className="h-4 w-4" data-testid="pm-review-enabled" />{tx.raw("m918")}</label>
          <Button type="submit" className="w-fit">{tx.raw("m300")}</Button>
        </form>
      </Card>

      {/* ─── ฟอร์มเพิ่มค่าใช้จ่ายแบบย่อ (30/11/2569 · ค่าตั้งต้นปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="expense-simple-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <Receipt className="h-4 w-4 text-(--brand-green)" />{tx.raw("m919")}</h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m920")}</p>
        <form action={saveExpenseSimpleFormAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={simpleFormOn} className="h-4 w-4" data-testid="expense-simple-enabled" />{tx.raw("m921")}</label>
          <Button type="submit" className="w-fit">{tx.raw("m300")}</Button>
        </form>
      </Card>

      {/* ─── งานจาก PR/PO ที่ค้าง (4/12/2569) ─── */}
      <Card className="mb-4 p-5" data-testid="po-tasks-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ShoppingCart className="h-4 w-4 text-(--brand-green)" />{tx.raw("m922")}</h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m923")}</p>
        <form action={savePoTasksAction} className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4">
            {/* รอ Boss อนุมัติไม่มีกำหนดส่ง/ไม่หัก (7/12/2569 "เหมือน task") — เก็บค่าเดิมไว้ ไม่ให้แก้ */}
            <input type="hidden" name="pending" value={poDays.pending} />
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m924")}<input type="number" name="approved" min={1} max={60} defaultValue={poDays.approved} className="h-9 w-28 rounded-md border border-(--line) bg-white px-2 text-sm text-(--ink)" data-testid="po-days-approved" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m925")}<input type="number" name="ordered" min={1} max={60} defaultValue={poDays.ordered} className="h-9 w-28 rounded-md border border-(--line) bg-white px-2 text-sm text-(--ink)" data-testid="po-days-ordered" />
            </label>
          </div>
          <div className="flex flex-col gap-1 text-xs text-(--ink-soft)">{tx.raw("m926")}<div className="w-56">
              <FormDateField name="dockFrom" defaultValue={poSet?.poDockFrom ? poSet.poDockFrom.toISOString().slice(0, 10) : ""} clearable placeholder={tx.raw("m927")} />
            </div>
          </div>
          <Button type="submit" className="w-fit">{tx.raw("m300")}</Button>
        </form>
        <form action={savePoInspectAction} className="mt-4 flex flex-col gap-2 border-t border-(--line) pt-4">
          <p className="text-sm font-semibold text-(--ink)">{tx.raw("m928")}</p>
          <p className="text-xs text-(--ink-soft)">{tx.raw("m929")}</p>
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={!!poSet?.poInspectEnabled} className="h-4 w-4" data-testid="po-inspect-enabled" />{tx.raw("m930")}</label>
          <Button type="submit" className="w-fit">{tx.raw("m300")}</Button>
        </form>
      </Card>

      {/* ─── ผู้ปิดงานจบใบเอง (2/12/2569 · ค่าตั้งต้นปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="closer-settle-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ClipboardCheck className="h-4 w-4 text-(--brand-green)" />{tx.raw("m931")}</h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m932")}</p>
        <form action={saveCloserSettleAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={settleOn} className="h-4 w-4" data-testid="closer-settle-enabled" />{tx.raw("m930")}</label>
          {!settleOn && (
            <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
              <input type="checkbox" name="tell" value="1" defaultChecked className="h-4 w-4" />{tx.raw("m933")}</label>
          )}
          <Button type="submit" className="w-fit">{tx.raw("m300")}</Button>
        </form>
      </Card>

      {/* ─── เตือนลงบิลค่าใช้จ่าย (กติกาเดิม หน้าตั้งค่าใหม่ 18/11/2569) ─── */}
      <Card className="mb-4 p-5">
        <ExpenseTrackingForm
          initialFrom={tracking.from ? tracking.from.toISOString().slice(0, 10) : null}
          initialDays={tracking.days}
          initialRecorderIds={tracking.recorderIds}
          initialRecorderOnly={tracking.recorderOnly ?? false}
          options={recorderOptions}
          allowedIds={expenseHolders}
          names={holderNames}
          pendingCount={pendingCount}
          today={todayBkk}
        />
      </Card>

      {/* ─── LINE config (ของโมดูลนี้โดยเฉพาะ) ─── */}
      <Card className="mb-4 p-5">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <MessageSquare className="h-4 w-4" style={{ color: "#06C755" }} /> LINE
          Messaging API
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m934")}</p>
        <form action={saveLineConfigAction} className="flex flex-col gap-3">
          <label className="text-sm">
            Channel Access Token
            <Input
              name="token"
              defaultValue={lineCfg?.channelAccessToken ?? ""}
              placeholder={tx.raw("m935")}
              className="mt-1"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="enabled"
              value="1"
              defaultChecked={lineCfg?.enabled ?? false}
            />{tx.raw("m936")}</label>
          <div>
            <Button type="submit" className="sm:w-40">{tx.raw("m300")}</Button>
          </div>
        </form>
      </Card>

      {/* ─── ผู้ใช้/บทบาท ย้ายไปหลังบ้านกลางแล้ว ─── */}
      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold text-(--ink)">{tx.raw("m937")}</h2>
        <p className="mb-3 text-xs text-(--ink-soft)">{tx.raw("m938")}</p>
        {canSeeUsers ? (
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/users">
              <Button variant="outline" size="sm" className="gap-1">{tx.raw("m939")}<ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Link>
            <Link href="/admin/roles">
              <Button variant="outline" size="sm" className="gap-1">{tx.raw("m940")}<ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        ) : (
          <p className="text-sm text-(--ink-soft)">{tx.raw("m941")}</p>
        )}
      </Card>
    </AppScaffold>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, FileText, MessageSquare } from "lucide-react";
import { requireOrg, hasPermission, SUPER_ADMIN_ROLE } from "@smartboss/auth";
import { Card } from "@smartboss/ui/components/card";
import { Button } from "@smartboss/ui/components/button";
import { Input } from "@smartboss/ui/components/input";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { getLineConfig, usersWithPermission } from "@/modules/maintenance/data/notify";
import { userNameMap } from "@/modules/maintenance/data/users";
import { loadCloserSettle, loadExpenseSimpleForm, loadExpenseTracking, pendingExpenseWorkOrders } from "@/modules/maintenance/data/expense-tracking";
import {
  AppScaffold,
  AppBarLink,
} from "@/modules/maintenance/components/app-scaffold";
import { savePoInspectAction, savePoTasksAction, saveCloserSettleAction, saveExpenseSimpleFormAction, saveLineConfigAction, savePmReviewAction, saveWoReviewAction } from "./actions";
import { ExpenseTrackingForm } from "@/modules/maintenance/components/expense-tracking-form";
import { prisma } from "@smartboss/database";
import { todayIso } from "@/modules/hr/lib/date";
import { loadPmReviewEnabled, loadWoReviewEnabled } from "@/modules/maintenance/data/work-order-review";
import { ClipboardCheck, Receipt, ShoppingCart } from "lucide-react";
import { FormDateField } from "@/modules/maintenance/components/form-date-field";
import { DEFAULT_PO_STAGE_DAYS } from "@/modules/report_task/lib/po-board";

export default async function MaintenanceSettingsPage() {
  const session = await requireOrg();
  if (!hasPermission(session, MAINT_PERMS.admin)) redirect("/");

  const lineCfg = await getLineConfig(session.orgId);
  const canSeeUsers = hasPermission(session, ADMIN_PERMS.userView);
  const tracking = await loadExpenseTracking(session.orgId);
  const expenseHolders = await usersWithPermission(session.orgId, MAINT_PERMS.expenseManage);
  // ชื่อของทั้งคนที่มีสิทธิ์และคนที่เคยติ๊กไว้ (ปิดบัญชี/ถอนสิทธิ์แล้วก็ยังขึ้นชื่อให้เอาออกได้)
  const holderNames = await userNameMap(session.orgId, [...expenseHolders, ...tracking.recorderIds]);
  // รายชื่อให้เลือก: แยกแผนก · ไม่รวมผู้ดูแลระบบสูงสุด (ไม่ใช่คนทำงานจริง)
  const holderRows = await prisma.user.findMany({
    where: { orgId: session.orgId, id: { in: expenseHolders } },
    select: { id: true, name: true, department: { select: { name: true } }, roles: { select: { role: { select: { code: true } } } } },
    orderBy: { name: "asc" },
  });
  const recorderOptions = holderRows
    .filter((u) => !u.roles.some((r) => r.role.code === SUPER_ADMIN_ROLE))
    .map((u) => ({ id: u.id, name: u.name, dept: u.department?.name ?? "ไม่ระบุแผนก" }));
  const todayBkk = todayIso();
  const pendingCount = (await pendingExpenseWorkOrders(session.orgId)).length;
  const reviewOn = await loadWoReviewEnabled(session.orgId);
  const pmReviewOn = await loadPmReviewEnabled(session.orgId);
  const settleOn = await loadCloserSettle(session.orgId);
  const simpleFormOn = await loadExpenseSimpleForm(session.orgId);
  const poSet = await prisma.performanceSetting.findUnique({
    where: { orgId: session.orgId },
    select: { poDockFrom: true, poDaysPending: true, poDaysApproved: true, poDaysOrdered: true, poInspectEnabled: true },
  });
  const poDays = {
    pending: poSet?.poDaysPending ?? DEFAULT_PO_STAGE_DAYS.pending,
    approved: poSet?.poDaysApproved ?? DEFAULT_PO_STAGE_DAYS.approved,
    ordered: poSet?.poDaysOrdered ?? DEFAULT_PO_STAGE_DAYS.ordered,
  };

  return (
    <AppScaffold
      title="ตั้งค่าแจ้งซ่อมบำรุง"
      width="max-w-none"
      actions={
        <AppBarLink href="/maintenance/settings/line-log" label="Log การส่ง LINE">
          <FileText className="h-5 w-5" />
        </AppBarLink>
      }
    >
      {/* ─── ตรวจใบงานก่อนบันทึกค่าใช้จ่าย (10/11/2569 · ค่าตั้งต้นเปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="wo-review-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ClipboardCheck className="h-4 w-4 text-(--brand-green)" /> ตรวจใบงานก่อนบันทึกค่าใช้จ่าย
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">
          ใบแจ้งซ่อมที่คนเปิด เมื่อช่างกดยืนยันงานเสร็จ จะไปรอให้คนเปิดใบกด ผ่าน / ไม่ผ่าน ก่อน (แบบงานบนบอร์ด) ผ่านแล้วถึงไปขั้นบันทึกค่าใช้จ่าย
          · ใบส่วนตัวไม่ต้องตรวจ · ใบ PM อัตโนมัติตั้งแยกด้านล่าง · ปิดแล้วใบที่รอตรวจอยู่ยังรอตรวจต่อจนกว่าจะกด
        </p>
        <form action={saveWoReviewAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={reviewOn} className="h-4 w-4" data-testid="wo-review-enabled" />
            เปิดใช้การตรวจใบงาน
          </label>
          <Button type="submit" className="w-fit">บันทึก</Button>
        </form>
      </Card>

      {/* ─── ใบ PM อัตโนมัติส่งตรวจ (6/12/2569 · ค่าตั้งต้นปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="pm-review-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ClipboardCheck className="h-4 w-4 text-(--brand-green)" /> ใบงาน PM ส่งตรวจก่อนปิด
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">
          เมื่อผู้รับผิดชอบกดยืนยันงานเสร็จ ใบ PM ที่ระบบเปิดตามรอบจะไปรอให้ <strong>คนสร้างแผน PM</strong> กด ผ่าน / ไม่ผ่าน ก่อน (ไม่ผ่านกลับไปแก้พร้อมกำหนดส่งใหม่) ·
          ต้องแนบรูปหลังแก้ไข หรือเขียนความคิดเห็นอย่างน้อย 1 อย่างก่อนส่งงาน · แผนเก่าที่ไม่มีคนสร้างจะไม่ถูกตรวจ · ปิดแล้วใบที่รอตรวจอยู่ยังรอตรวจต่อจนกว่าจะกด
        </p>
        <form action={savePmReviewAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={pmReviewOn} className="h-4 w-4" data-testid="pm-review-enabled" />
            ให้ใบ PM ส่งตรวจ
          </label>
          <Button type="submit" className="w-fit">บันทึก</Button>
        </form>
      </Card>

      {/* ─── ฟอร์มเพิ่มค่าใช้จ่ายแบบย่อ (30/11/2569 · ค่าตั้งต้นปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="expense-simple-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <Receipt className="h-4 w-4 text-(--brand-green)" /> ฟอร์มเพิ่มค่าใช้จ่ายแบบย่อ
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">
          หน้าเพิ่มค่าใช้จ่ายจะไม่มีช่องแนบรูปใบเสร็จและรายละเอียดใบเสร็จ ส่วน &quot;ค่าอะไร&quot; รวมเป็นค่าของ / อุปกรณ์ / ค่าแรงอย่างเดียว
          ไม่ต้องเลือก และไม่คิดหัก ณ ที่จ่าย · ไม่บังคับแนบใบเสร็จ · รายการที่บันทึกไว้แล้วไม่เปลี่ยน
        </p>
        <form action={saveExpenseSimpleFormAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={simpleFormOn} className="h-4 w-4" data-testid="expense-simple-enabled" />
            ใช้ฟอร์มแบบย่อ
          </label>
          <Button type="submit" className="w-fit">บันทึก</Button>
        </form>
      </Card>

      {/* ─── งานจาก PR/PO ที่ค้าง (4/12/2569) ─── */}
      <Card className="mb-4 p-5" data-testid="po-tasks-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ShoppingCart className="h-4 w-4 text-(--brand-green)" /> งาน PR/PO ที่ค้าง
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">
          ใบสั่งซื้อที่ยังไม่จบขึ้นบอร์ดงานของคนที่ต้องทำ พร้อมกำหนดส่งของแต่ละขั้น (นับจากวันที่เข้าขั้นนั้น) เลยกำหนดแล้วหักคะแนนเหมือนงานปกติ
          ใช้คะแนนค่าเดียวกับ &quot;ใบงานเกินกำหนด&quot; · ไม่ใส่วันเริ่มหัก = ยังไม่หักคะแนน · ใบที่เข้าขั้นก่อนวันเริ่มหักไม่โดนหักย้อนหลัง
          · เมื่อเริ่มหักแล้ว ระบบเตือนคนรับผิดชอบก่อนครบกำหนด 1 วัน · ทำไม่ทันกด &quot;ขอเลื่อนกำหนดส่ง&quot; ในใบได้ คนที่อนุมัติ PR ได้เป็นคนอนุมัติ
        </p>
        <form action={savePoTasksAction} className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">
              รอ Boss อนุมัติ (วัน)
              <input type="number" name="pending" min={1} max={60} defaultValue={poDays.pending} className="h-9 w-28 rounded-md border border-(--line) bg-white px-2 text-sm text-(--ink)" data-testid="po-days-pending" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">
              PO ที่ได้รับ รอเริ่มซื้อ (วัน)
              <input type="number" name="approved" min={1} max={60} defaultValue={poDays.approved} className="h-9 w-28 rounded-md border border-(--line) bg-white px-2 text-sm text-(--ink)" data-testid="po-days-approved" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-(--ink-soft)">
              กำลังซื้อของ (วัน)
              <input type="number" name="ordered" min={1} max={60} defaultValue={poDays.ordered} className="h-9 w-28 rounded-md border border-(--line) bg-white px-2 text-sm text-(--ink)" data-testid="po-days-ordered" />
            </label>
          </div>
          <div className="flex flex-col gap-1 text-xs text-(--ink-soft)">
            เริ่มหักคะแนนตั้งแต่วันที่ (เว้นว่าง = ไม่หัก)
            <div className="w-56">
              <FormDateField name="dockFrom" defaultValue={poSet?.poDockFrom ? poSet.poDockFrom.toISOString().slice(0, 10) : ""} clearable placeholder="ยังไม่หักคะแนน" />
            </div>
          </div>
          <Button type="submit" className="w-fit">บันทึก</Button>
        </form>
        <form action={savePoInspectAction} className="mt-4 flex flex-col gap-2 border-t border-(--line) pt-4">
          <p className="text-sm font-semibold text-(--ink)">ตรวจรับของ</p>
          <p className="text-xs text-(--ink-soft)">
            เปิดแล้ว กดรับของแล้วใบยังไม่จบ ขึ้นคอลัมน์รอตรวจของคนเปิด PR ให้กดผ่านหรือไม่ผ่าน (ไม่ผ่าน = บอกว่ามีปัญหาอะไร แล้วเปิดคืนของต่อได้)
            · ไม่หักคะแนนขั้นนี้ · ใบที่รับของก่อนเปิดไม่ต้องตรวจ
          </p>
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={!!poSet?.poInspectEnabled} className="h-4 w-4" data-testid="po-inspect-enabled" />
            เปิดใช้
          </label>
          <Button type="submit" className="w-fit">บันทึก</Button>
        </form>
      </Card>

      {/* ─── ผู้ปิดงานจบใบเอง (2/12/2569 · ค่าตั้งต้นปิด) ─── */}
      <Card className="mb-4 p-5" data-testid="closer-settle-settings">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-(--ink)">
          <ClipboardCheck className="h-4 w-4 text-(--brand-green)" /> ผู้ปิดงานใส่ค่าใช้จ่ายเองได้
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">
          เปิดแล้วตอนปิดงานเลือกได้ 3 ข้อ · ไม่มีค่าใช้จ่าย = ตรวจผ่านแล้วจบ · รู้ราคาแล้ว = ใส่ราคา ตรวจผ่านแล้วระบบลงค่าใช้จ่ายให้ จบ
          · ยังไม่รู้ราคา = ตรวจผ่านแล้วคนลงค่าใช้จ่ายลงยอด · ใบที่ไม่ต้องตรวจ (PM อัตโนมัติ) ข้ามขั้นตรวจ · คนลงค่าใช้จ่ายแก้ยอดทีหลังได้
        </p>
        <form action={saveCloserSettleAction} className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
            <input type="checkbox" name="enabled" value="1" defaultChecked={settleOn} className="h-4 w-4" data-testid="closer-settle-enabled" />
            เปิดใช้
          </label>
          {!settleOn && (
            <label className="flex w-fit items-center gap-2 text-sm text-(--ink)">
              <input type="checkbox" name="tell" value="1" defaultChecked className="h-4 w-4" />
              ตอนเปิดใช้ ส่งแจ้งเตือนวิธีใช้ให้ทุกคนที่ปิดงานได้ (ไม่รวม Boss)
            </label>
          )}
          <Button type="submit" className="w-fit">บันทึก</Button>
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
        <p className="mb-3 text-xs text-(--ink-soft)">
          แต่ละบริษัทใช้ LINE Official Account ของตัวเอง — ใส่ Channel Access Token
          จาก LINE Developers
        </p>
        <form action={saveLineConfigAction} className="flex flex-col gap-3">
          <label className="text-sm">
            Channel Access Token
            <Input
              name="token"
              defaultValue={lineCfg?.channelAccessToken ?? ""}
              placeholder="วาง token ที่นี่"
              className="mt-1"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="enabled"
              value="1"
              defaultChecked={lineCfg?.enabled ?? false}
            />
            เปิดใช้งานการแจ้งเตือน LINE
          </label>
          <div>
            <Button type="submit" className="sm:w-40">
              บันทึก
            </Button>
          </div>
        </form>
      </Card>

      {/* ─── ผู้ใช้/บทบาท ย้ายไปหลังบ้านกลางแล้ว ─── */}
      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold text-(--ink)">
          ผู้ใช้งานและบทบาท
        </h2>
        <p className="mb-3 text-xs text-(--ink-soft)">
          ย้ายไปจัดการรวมที่หลังบ้านแล้ว เพื่อให้สิทธิ์ของทุกโมดูลอยู่ที่เดียวกัน
          — รวมถึงการผูก LINE User ID ของแต่ละคน
        </p>
        {canSeeUsers ? (
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/users">
              <Button variant="outline" size="sm" className="gap-1">
                จัดการผู้ใช้งาน <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Link>
            <Link href="/admin/roles">
              <Button variant="outline" size="sm" className="gap-1">
                บทบาท &amp; สิทธิ์ <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        ) : (
          <p className="text-sm text-(--ink-soft)">
            ต้องมีสิทธิ์เข้าหลังบ้าน — ติดต่อผู้ดูแลระบบ
          </p>
        )}
      </Card>
    </AppScaffold>
  );
}

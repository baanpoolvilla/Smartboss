import { Input } from "@smartboss/ui/components/input";
import { textareaClass } from "@/modules/maintenance/components/ui";
import { FilePreviewInput } from "@/modules/maintenance/components/photos";
import { WoTagsInput } from "@/modules/maintenance/components/wo-tags";
import { WoLinkInputs } from "@/modules/maintenance/components/wo-link-inputs";
import { MultiPicker, AssigneeAndCc } from "@/modules/maintenance/components/multi-picker";
import { createWorkOrderAction } from "@/app/(shell)/maintenance/work-orders/actions";
import { todayBangkok } from "@/modules/maintenance/lib/no-past-date";
import { readChecklistTemplate } from "@/modules/maintenance/lib/work-order-checklist";
import { roleLabel } from "@/modules/maintenance/lib/role-label";
import { SubmitButton } from "@/modules/maintenance/components/submit-button";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { ReportPrefill } from "@/modules/maintenance/components/report-prefill";
import { WoAdvancedOptions, WoDueDateField, WoPriorityField, WoPrivateToggle, WoRequiredGuard } from "@/modules/maintenance/components/wo-form-fields";
import { WoCancel, WoCloseOnSaved } from "@/modules/maintenance/components/wo-create-dialog";
import { InitialAvatar } from "@/modules/maintenance/components/wo-card";
import { AlignLeft, CalendarDays, House, Paperclip, Tag, Type, type LucideIcon } from "lucide-react";
import { getTx } from "@/lib/i18n-server";
import { labelIn } from "@/modules/maintenance/lib/label-en";

export interface WorkOrderPrefillParams {
  title?: string;
  propertyId?: string;
  additionalPropertyIds?: string;
  technicianId?: string;
  assetId?: string;
  priority?: string;
  dueDate?: string;
  pmScheduleId?: string;
  pmScheduleIds?: string;
  description?: string;
  fromReport?: string;
}

/** แถวของฟอร์ม: ไอคอนซ้าย + เนื้อหา — จัดวางแบบหน้าสร้างงาน (ผู้ใช้ 2/11/2569 "ให้เหมือนรูปแบบของ task") */
function Row({ icon: Icon, children, className = "" }: { icon: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <div className={`grid grid-cols-[20px_1fr] items-start gap-3 ${className}`}>
      <Icon className="mt-2.5 h-[18px] w-[18px] text-(--ink-soft)" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** ฟอร์มสร้างใบแจ้งซ่อม — ใช้ทั้งหน้า /work-orders/new และหน้าต่างซ้อนบนบอร์ด (inDialog) */
export async function WorkOrderCreateForm({
  sp = {},
  plan = null,
  properties,
  users,
  currentUserId,
  canOpenPr,
  defaultNoExpense = false,
  inDialog = false,
  tagSuggestions,
}: {
  sp?: WorkOrderPrefillParams;
  plan?: { assignedTo: string | null; groupMemberIds: string[]; completionRule: string | null; checklist: unknown } | null;
  properties: { id: string; name: string; archivedAt?: Date | null }[];
  users: { id: string; name: string; roleCodes: Parameters<typeof roleLabel>[0] }[];
  currentUserId: string;
  canOpenPr: boolean;
  defaultNoExpense?: boolean;
  inDialog?: boolean;
  /** แท็กที่บริษัทเคยใช้ */
  tagSuggestions?: string[];
}) {
  const tx = await getTx("maint");
  const en = tx.raw("lang") === "en";
  // ทุกคนที่สร้างใบได้ เลือกผู้รับผิดชอบได้ทั้งองค์กร — เดิมผู้ดูแลบ้านเห็นแค่ช่าง/ผู้ดูแลบ้าน (ผู้ใช้ 6/11/2569)
  const assignable = users;
  const prefillProps = [
    ...(sp.propertyId ? [sp.propertyId] : []),
    ...(sp.additionalPropertyIds ? sp.additionalPropertyIds.split(",").filter(Boolean) : []),
  ];
  const userOptions = users.map((u) => ({ id: u.id, label: u.name, sub: labelIn(en, roleLabel(u.roleCodes)) }));
  const session = { userId: currentUserId };

  return (
    <PasteDropFiles label={tx.raw("m2")}>
    {/* noValidate: ให้ WoRequiredGuard บอกเป็นภาษาไทยทีเดียวว่าขาดอะไรบ้าง — ไม่งั้นเบราว์เซอร์เด้ง
        "Please select an item in the list." (อังกฤษ ทีละช่อง) ก่อน แล้วข้อความไทยไม่ขึ้นเลย (ทดสอบ 3/11/2569)
        ช่องที่ต้องกรอกถูกตรวจซ้ำที่เซิร์ฟเวอร์อยู่แล้ว (createWorkOrderAction) */}
    <form action={createWorkOrderAction} noValidate className="group/wo flex flex-col gap-3 sm:gap-4">
      {inDialog && <WoCloseOnSaved />}
      {sp.fromReport && <ReportPrefill />}
      {sp.assetId && <input type="hidden" name="assetId" value={sp.assetId} />}
      {sp.pmScheduleId && (
        <input type="hidden" name="pmScheduleId" value={sp.pmScheduleId} />
      )}
      {sp.pmScheduleIds &&
        sp.pmScheduleIds
          .split(",")
          .filter(Boolean)
          .map((pid) => (
            <input key={pid} type="hidden" name="pmScheduleIds" value={pid} />
          ))}

      <WoRequiredGuard />
      <WoPrivateToggle />

      <Row icon={Type}>
        <div className="flex items-center gap-2 border-b border-(--line) pb-1">
          <Input
            name="title"
            required
            maxLength={200}
            defaultValue={sp.title ?? ""}
            placeholder={tx.raw("m3")}
            aria-label={tx.raw("m4")}
            className="h-10 flex-1 border-0 px-0 text-base font-semibold shadow-none focus-visible:ring-0"
          />
          <WoPriorityField defaultValue={sp.priority} />
        </div>
      </Row>

      <Row icon={AlignLeft}>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-(--ink-soft)">{tx.raw("m5")}</span>
          <textarea
            name="description"
            rows={3}
            maxLength={2000}
            defaultValue={sp.description ?? ""}
            placeholder={tx.raw("m6")}
            className={textareaClass}
          />
        </label>
      </Row>

      {/* บ้าน · ผู้รับผิดชอบ แถวเดียวทุกขนาดจอ ไม่กินที่ (ผู้ใช้ 5/11/2569) · CC อยู่ในตัวเลือกขั้นสูง
          ใบส่วนตัว: ผู้รับผิดชอบคือคนเปิดเอง — ซ่อนช่องนั้น บ้านขยายเต็มแถว */}
      <Row icon={House}>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] sm:gap-3">
          <div data-wo-field="house" className="min-w-0 sm:group-data-[private=1]/wo:col-span-2">
          <MultiPicker
          name="propertyIds"
          title={tx.raw("m7")}
          heading={tx.raw("m8")}
          boxed
          quickPick
          emptyText={tx.raw("m7")}
          addLabel={tx.raw("m7")}
          options={properties.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, label: p.name }))}
          defaultSelected={prefillProps}
        />
          </div>
          <div className="contents group-data-[private=1]/wo:hidden">
          <AssigneeAndCc
            users={assignable.map((u) => ({
              id: u.id,
              label: u.name,
              sub: labelIn(en, roleLabel(u.roleCodes)),
            }))}
            defaultAssignee={sp.technicianId ?? plan?.assignedTo ?? ""}
            defaultMembers={plan?.groupMemberIds ?? []}
            defaultRule={plan?.completionRule ?? "all"}
            defaultChecklist={readChecklistTemplate(plan?.checklist)}
            withChecklist
            checklistSlotId="wo-checklist-slot"
          />
          </div>
        </div>
      </Row>

      <Row icon={CalendarDays}>
        <WoDueDateField defaultValue={sp.dueDate} minDate={todayBangkok()} />
      </Row>

      {/* เช็กลิสต์เห็นในฟอร์มเลยแบบงาน (ผู้ใช้ 14/12/2569 "ต้องกดเข้าไปดู") · รูปภาพยังอยู่ในตัวเลือกขั้นสูง (6/11/2569) */}
      <div id="wo-checklist-slot" className="flex flex-col pl-8 empty:hidden" />
      {/* รูปและลิงก์อยู่หน้าฟอร์มเลย ไม่ต้องเปิดตัวเลือกขั้นสูง (ผู้ใช้ 21/12/2569 — แทนกติกา 6/11 ที่ซ่อนรูปไว้) */}
      <Row icon={Paperclip}>
        <div className="flex min-w-0 flex-col gap-2">
          <FilePreviewInput name="photos" label={tx.raw("m9")} attachStyle editable videos />
          <WoLinkInputs />
        </div>
      </Row>
      <Row icon={Tag}>
        <WoTagsInput suggestions={tagSuggestions} />
      </Row>
      <div className="pl-8">
        <WoAdvancedOptions canOpenPr={canOpenPr} defaultNoExpense={defaultNoExpense} ccOptions={userOptions}>
        </WoAdvancedOptions>
      </div>

      <div className="-mx-5 -mb-5 mt-1 flex items-center justify-between gap-2 border-t border-(--line) px-5 py-3">
        <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-(--ink-soft)">
          <InitialAvatar name={users.find((u) => u.id === session.userId)?.name ?? tx.raw("m10")} />
          <span className="truncate max-[359px]:hidden">
            <span className="hidden sm:inline">{tx.raw("m11")}</span>
            <span className="font-medium text-(--ink)">{users.find((u) => u.id === session.userId)?.name ?? tx.raw("m10")}</span>
          </span>
        </span>
        <div className="flex shrink-0 gap-2">
          <WoCancel inDialog={inDialog} />
          <SubmitButton className="w-auto px-5">{tx.raw("m1")}</SubmitButton>
        </div>
      </div>
    </form>
    </PasteDropFiles>
  );
}

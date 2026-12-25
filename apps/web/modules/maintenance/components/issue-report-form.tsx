"use client";

import { useActionState } from "react";
import { Input } from "@smartboss/ui/components/input";
import { reportIssueAction, type IssueReportState } from "@/app/(shell)/maintenance/work-orders/report-actions";
import { FilePreviewInput } from "@/modules/maintenance/components/photos";
import { SubmitButton } from "@/modules/maintenance/components/submit-button";
import { textareaClass } from "@/modules/maintenance/components/ui";
import { WoCancel } from "@/modules/maintenance/components/wo-create-dialog";
import { useHrUiTx } from "@/lib/area-tx/hr-ui";
import { errorText } from "@/lib/error-text";

const fieldClass = "h-11 w-full rounded-(--radius) border border-(--line) bg-(--bg) px-3 text-[15px] text-(--ink)";

/** ฟอร์มสั้นสำหรับพนักงานที่ไม่มีสิทธิ์สร้างใบงาน — คนรับเรื่องเป็นคนมอบหมายและตั้งกำหนดส่งต่อ */
export function IssueReportForm({ properties }: { properties: { id: string; name: string }[] }) {
  const tx = useHrUiTx();
  const [state, action] = useActionState<IssueReportState, FormData>(reportIssueAction, {});

  if (state.code !== undefined) {
    return (
      <div className="flex flex-col gap-4" data-testid="issue-report-done">
        <p className="rounded-(--radius) border border-(--line) bg-(--bg-soft) p-4 text-[15px] text-(--ink)">{tx.raw("k411")}{state.code}{tx.raw("k412")}{state.receiver}{tx.raw("k413")}</p>
        <div className="flex justify-end"><WoCancel inDialog label={tx.raw("k414")} /></div>
      </div>
    );
  }
  if (properties.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[15px] text-(--ink)">{tx.raw("k415")}</p>
        <div className="flex justify-end"><WoCancel inDialog /></div>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-(--ink)">{tx.raw("k416")}<Input name="title" required maxLength={200} placeholder={tx.raw("k417")} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-(--ink)">{tx.raw("k418")}<select name="propertyId" required defaultValue={properties.length === 1 ? properties[0]!.id : ""} className={fieldClass}>
          <option value="" disabled>{tx.raw("k419")}</option>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-(--ink)">{tx.raw("k420")}<textarea name="description" rows={3} maxLength={4000} className={textareaClass} placeholder={tx.raw("k421")} />
      </label>
      <FilePreviewInput name="photos" label={tx.raw("k422")} attachStyle editable videos />
      <label className="flex items-center gap-2.5 text-sm text-(--ink)">
        <input type="checkbox" name="urgent" value="1" className="h-5 w-5" />{tx.raw("k423")}</label>
      {state.error && <p role="alert" className="text-sm text-(--danger)">{errorText(state.error)}</p>}
      <div className="flex justify-end gap-2">
        <WoCancel inDialog />
        <SubmitButton>{tx.raw("k424")}</SubmitButton>
      </div>
    </form>
  );
}

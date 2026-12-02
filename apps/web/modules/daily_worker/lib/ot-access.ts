import { hasPermission } from "@smartboss/auth";

import { REQ_PERMS } from "@/modules/requests/permissions";
import { DW_PERMS } from "../permissions";

/** เห็นแท็บ "OT คนงาน" — เข้าหน้าคนงานได้ และลง/ดู/อนุมัติ OT ได้ */
export function canSeeWorkerOt(session: Parameters<typeof hasPermission>[0]): boolean {
  return (
    [DW_PERMS.view, DW_PERMS.manage, DW_PERMS.override, DW_PERMS.pay].some((p) => hasPermission(session, p)) &&
    hasPermission(session, REQ_PERMS.access) &&
    [REQ_PERMS.approve, REQ_PERMS.approveCeo, REQ_PERMS.viewAll, REQ_PERMS.fileOthers].some((p) => hasPermission(session, p))
  );
}

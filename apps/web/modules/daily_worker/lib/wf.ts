import "server-only";
import { requireOrg } from "@smartboss/auth";
import { wfFetch as wfFetchRaw, WorkforceError } from "@/modules/hr/lib/api";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";

/**
 * เรียกระบบบุคคล — ถ้าโดน 403 (สิทธิ์ "จัดการคนงาน" ของคนกดยังไม่ถูกส่งไปฝั่งระบบบุคคล) ส่งสิทธิ์ของคนกดคนเดียว
 * แล้วลองใหม่ครั้งเดียว ไม่ต้องให้แอดมินไปกดบันทึกผู้ใช้หรือรัน wf:sync เอง
 */
export function makeWf() {
  // ส่งสิทธิ์ไม่เกินครั้งเดียวต่อการกดหนึ่งครั้ง — คำขอที่ยิงพร้อมกันรอผลเดียวกันแล้วลองใหม่คนละครั้ง
  let syncing: Promise<void> | null = null;
  return async function wfFetch<T>(path: string, options: Parameters<typeof wfFetchRaw>[1] = {}): Promise<T> {
    try {
      return await wfFetchRaw<T>(path, options);
    } catch (error) {
      if (!(error instanceof WorkforceError) || error.status !== 403) throw error;
      syncing ??= requireOrg().then((session) => syncUserToWorkforce(session.userId, session.orgId, session.userId));
      await syncing;
      return wfFetchRaw<T>(path, options);
    }
  };
}

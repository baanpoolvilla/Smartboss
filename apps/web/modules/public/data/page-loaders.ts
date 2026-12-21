import "server-only";
import { lookupInvite } from "@/modules/admin/data/invites";
import { resolveShareLink } from "@/modules/company-files/data/files";
import { getUploadContext, listExternalPhotos } from "@/modules/maintenance/data/external-upload";
import { loadSecuritySettings } from "@/lib/security-settings";

/**
 * ข้อมูลของหน้าสาธารณะที่เข้าด้วยลิงก์/โทเคน (ไม่ต้องล็อกอิน) — เรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ไม่มี session: สิทธิ์ทั้งหมดมาจากโทเคนในลิงก์ · ฟังก์ชันรับ params อย่างเดียว
 */
type Params = Record<string, string | undefined>;

async function pubJoin(_session: unknown, params: Params) {
  const invite = await lookupInvite(params.token ?? "");
  const minPassword = invite.ok ? (await loadSecuritySettings(invite.orgId)).passwordMinLength : 12;
  return { invite, minPassword };
}

async function pubShare(_session: unknown, params: Params) {
  const link = await resolveShareLink(params.token ?? "");
  return { link };
}

async function pubUpload(_session: unknown, params: Params) {
  const ctx = await getUploadContext(params.token ?? "");
  const rows = ctx ? await listExternalPhotos(ctx.orgId, ctx.workOrderId) : [];
  return { ctx, rows };
}

export const publicLoaders = {
  "pub.join": pubJoin,
  "pub.share": pubShare,
  "pub.upload": pubUpload,
};

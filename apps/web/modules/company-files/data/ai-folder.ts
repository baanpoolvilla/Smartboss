import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { semanticEnabled } from "@/modules/report_task/lib/boss-brief/semantic";
import { AI_FOLDER_NAME, aiFolderId } from "../lib/ai-folder";
import { COMPANY_FILES_PERMS } from "../permissions";

/**
 * สร้างโฟลเดอร์ความรู้ให้บริษัทครั้งแรกที่ผู้ดูแลไฟล์เปิดหน้าหลัก · ปิด SEMANTIC_SEARCH = ไม่ทำอะไร
 * มีอยู่แล้ว (รวมที่อยู่ในถังขยะ) = ไม่สร้างซ้ำ · สร้างไม่ได้ต้องไม่ทำให้หน้าไฟล์ล้ม
 */
export async function ensureAiFolder(session: OrgSession): Promise<void> {
  if (!semanticEnabled() || !hasPermission(session, COMPANY_FILES_PERMS.manage)) return;
  const { orgId, userId } = session;
  const id = aiFolderId(orgId);
  try {
    if (await prisma.companyFolder.findFirst({ where: { id, orgId }, select: { id: true } })) return;
    await prisma.companyFolder.create({ data: { id, orgId, parentId: null, name: AI_FOLDER_NAME, createdBy: userId } });
  } catch (error) {
    console.warn("[company-files] สร้างโฟลเดอร์ความรู้ AI ไม่ได้:", error instanceof Error ? error.message : error);
  }
}

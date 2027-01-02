import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { getStorageBreakdown } from "@/modules/admin/data/storage-breakdown";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { COMPANY_FILES_PERMS } from "@/modules/company-files/permissions";
import { ensureAiFolder } from "@/modules/company-files/data/ai-folder";
import {
  getFolderPath,
  listAllFiles,
  listFileActivity,
  listFileVersions,
  listFolder,
  listMovableFolders,
  listRoomFolders,
  listShareLinks,
  listTrash,
  searchFiles,
} from "@/modules/company-files/data/files";

/**
 * ข้อมูลของหน้าไฟล์บริษัท — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;

/* ไม่มีสิทธิ์ต้องตอบ { redirect } จาก loader — ปล่อยให้ listFolder/listTrash สั่ง redirect เองในเส้นอ่านกลางจะกลายเป็นหน้า 500 */
const noAccess = (session: OrgSession) => !hasPermission(session, COMPANY_FILES_PERMS.access);

async function cfHome(session: OrgSession, params: Params) {
  if (noAccess(session)) return { redirect: "/" };
  const query = (params.q ?? "").trim();
  const folderId = params.folder ?? null;
  if (folderId === null) await ensureAiFolder(session);
  // "ห้องรายงาน" กับลิสต์ไฟล์ทั้งหมดโชว์แค่ที่หน้าราก — เข้าไปในโฟลเดอร์ใดโฟลเดอร์หนึ่งแล้วก็เป็นการเรียกดูแบบปกติ
  const [{ folders, files }, path, roomFolders, allFiles] = await Promise.all([
    listFolder(folderId),
    getFolderPath(folderId),
    folderId === null ? listRoomFolders() : Promise.resolve([]),
    folderId === null ? listAllFiles() : Promise.resolve(null),
  ]);
  // ชื่อคนอัปโหลด/แก้ล่าสุดของไฟล์ในโฟลเดอร์นี้ (query ผูก orgId ให้ครบตาม tenant-guard)
  const nameIds = Array.from(new Set(files.flatMap((f) => [f.createdBy, f.updatedBy].filter((x): x is string => !!x))));
  const nameRows = nameIds.length
    ? await prisma.user.findMany({ where: { id: { in: nameIds }, orgId: session.orgId }, select: { id: true, name: true } })
    : [];
  const searchResults = query ? await searchFiles(query) : null;
  const canSeeStorage = hasPermission(session, COMPANY_FILES_PERMS.manage) || hasPermission(session, ADMIN_PERMS.orgManage);
  return { folders, files, path, roomFolders, allFiles, nameRows, searchResults, canSeeStorage };
}

/** ผลตามความหมายใต้ผลค้นปกติ — โหลดแยกเพื่อไม่ให้ผลค้นชื่อไฟล์ต้องรอ · โหลดโมดูลเมื่อเรียกเท่านั้น (ปิดอยู่ = ไม่มีใครเรียก) */
async function cfMeaning(session: OrgSession, params: Params) {
  const { meaningSearch } = await import("@/modules/company-files/data/meaning-search");
  return meaningSearch(session, params.q ?? "");
}

async function cfStorage(session: OrgSession) {
  if (!hasPermission(session, COMPANY_FILES_PERMS.manage) && !hasPermission(session, ADMIN_PERMS.orgManage)) return { redirect: "/company-files" };
  const data = await getStorageBreakdown(session.orgId);
  return { data };
}

async function cfTrash(session: OrgSession) {
  if (noAccess(session)) return { redirect: "/" };
  return { items: await listTrash() };
}

async function cfFile(session: OrgSession, params: Params) {
  if (noAccess(session)) return { redirect: "/" };
  const id = params.id ?? "";
  const file = await prisma.companyFile.findFirst({ where: { id, orgId: session.orgId } });
  if (!file) return { notFound: true as const };
  // listFileVersions/listShareLinks ทั้งคู่โยน error ถ้าไฟล์นี้อยู่ในโฟลเดอร์ห้องที่เข้าไม่ได้ — ตอบเหมือน "ไม่พบ"
  let versions: Awaited<ReturnType<typeof listFileVersions>>;
  let shareLinks: Awaited<ReturnType<typeof listShareLinks>>;
  try {
    [versions, shareLinks] = await Promise.all([listFileVersions(id), listShareLinks(id)]);
  } catch {
    return { notFound: true as const };
  }
  const uploaderIds = Array.from(new Set([file.createdBy, ...versions.map((v) => v.uploadedBy)]));
  // orgId ซ้ำซ้อนกับ file ที่ query ด้วย orgId ไปแล้วข้างบน — เติมไว้เป็นกำแพงชั้นสอง
  const uploaders =
    uploaderIds.length > 0
      ? await prisma.user.findMany({ where: { orgId: session.orgId, id: { in: uploaderIds } }, select: { id: true, name: true } })
      : [];
  const movableFolders = await listMovableFolders();
  const activity = await listFileActivity(id).catch(() => []);
  return { file, versions, shareLinks, uploaders, movableFolders, activity };
}

export const companyFilesLoaders = {
  "cf.home": cfHome,
  "cf.meaning": cfMeaning,
  "cf.storage": cfStorage,
  "cf.trash": cfTrash,
  "cf.file": cfFile,
};

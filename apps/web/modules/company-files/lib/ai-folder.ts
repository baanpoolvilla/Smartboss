/**
 * โฟลเดอร์ "ความรู้สำหรับ AI" — บริษัทละหนึ่งโฟลเดอร์ในไฟล์บริษัท
 * รหัสโฟลเดอร์คำนวณจากบริษัท จึงเปลี่ยนชื่อได้โดยระบบยังจำได้ และไม่ต้องแก้ฐานข้อมูล
 */
export const AI_FOLDER_NAME = "ความรู้สำหรับ AI";
export const aiFolderId = (orgId: string): string => `ai-kb-${orgId}`;
export const isAiFolder = (folderId: string | null): boolean => !!folderId?.startsWith("ai-kb-");

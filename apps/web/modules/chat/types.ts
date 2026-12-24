import type { ProposalView } from "@/modules/ads/lib/proposal-types";

/**
 * ชนิดข้อมูลของโมดูลแชท — ไฟล์นี้ไม่มี "server-only" และไม่ import อะไรที่ผูกกับ
 * เซิร์ฟเวอร์ (prisma ฯลฯ) โดยตั้งใจ เพื่อให้ทั้ง data/*.ts (server) และ
 * store/components ฝั่ง client import ชนิดเดียวกันได้ ไม่ต้องประกาศซ้ำสองที่
 */

/** "sticker" = สติกเกอร์บริษัท (chat.stickers) — ไม่หมดอายุ ไม่นับเป็นรูปในแท็บสื่อ */
export type ChatAttachmentKind = "image" | "file" | "audio" | "video" | "sticker";

export interface ChatAttachment {
  url: string;
  name: string;
  mime: string;
  size: number;
  kind: ChatAttachmentKind;
  /** รูปย่อ (~400px) ไว้แสดงในห้อง — รูปเต็มโหลดเมื่อกดดูเท่านั้น */
  thumbUrl?: string;
  /** ขนาดรูปจริง — จองพื้นที่ไว้ก่อนรูปโหลดเสร็จ ข้อความจะได้ไม่กระโดด */
  width?: number;
  height?: number;
  /** ความยาวข้อความเสียง */
  durationMs?: number;
  /** หมดอายุแล้ว — ไฟล์ถูกลบ เหลือแค่ร่องรอย (url ว่าง) ดู lib/retention.ts */
  expired?: boolean;
  /** วันหมดอายุ (รูป/วิดีโอ/เสียง ที่ยังไม่อยู่ในอัลบั้ม) — ไม่มี = ไม่หมดอายุ */
  expiresAt?: string;
}

/** สติกเกอร์ของบริษัท (modules/chat/data/stickers.ts) */
export interface ChatStickerDTO {
  id: string;
  /** null = ยังไม่ได้จัดหมวด ("ทั่วไป") */
  packId: string | null;
  name: string;
  keywords: string;
  url: string;
  width?: number;
  height?: number;
}

/** หมวดสติกเกอร์ — เรียงตามลำดับที่แอดมินจัด */
export interface ChatStickerPackDTO {
  id: string;
  name: string;
}

export interface ChatAlbumDTO {
  id: string;
  channelId: string;
  name: string;
  createdById: string;
  itemCount: number;
  cover: { url: string; thumbUrl: string | null; kind: string } | null;
  updatedAt: string;
}

export interface ChatAlbumItemDTO {
  id: string;
  url: string;
  thumbUrl: string | null;
  kind: "image" | "video";
  mime: string;
  name: string;
  width: number | null;
  height: number | null;
  addedById: string;
  createdAt: string;
  /** ลบออกจากอัลบั้มได้ (คนเพิ่ม หรือแอดมินห้อง) */
  canRemove: boolean;
}

export interface ChatReactionDTO {
  emoji: string;
  userIds: string[];
}

export interface ChatReplyPreview {
  id: string;
  authorId: string;
  body: string | null;
  attachmentKind: ChatAttachmentKind | null;
  deleted: boolean;
}

/** การ์ดโน้ตในห้อง (ChatMessage kind "note") — ย่อจากโน้ตจริง กดแล้วเปิดโน้ตเต็ม */
export interface ChatNotePreview {
  id: string;
  excerpt: string;
  thumbUrl: string | null;
  imageCount: number;
}

export interface ChatNoteDTO {
  id: string;
  channelId: string;
  authorId: string;
  body: string;
  attachments: ChatAttachment[];
  createdAt: string;
  updatedAt: string;
  /** แก้ไขหลังโพสต์ */
  edited: boolean;
  likeUserIds: string[];
  commentCount: number;
  /** แก้/ลบได้ (คนเขียน หรือแอดมินห้อง) */
  canEdit: boolean;
}

export interface ChatNoteCommentDTO {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  /** ลบได้ (คนคอมเมนต์ คนเขียนโน้ต หรือแอดมินห้อง) */
  canDelete: boolean;
  /** แก้ได้ — เฉพาะคนคอมเมนต์เอง */
  canEdit?: boolean;
  editedAt?: string | null;
  edits?: { at: string; body: string | null }[];
}

/** การ์ดอัลบั้มในห้อง (ChatMessage kind "album") — "X เพิ่มรูป N รูปในอัลบั้ม …" แบบ LINE · กดแล้วเปิดอัลบั้ม */
export interface ChatAlbumCard {
  albumId: string;
  /** ชื่ออัลบั้มตอนนี้ (เปลี่ยนชื่อทีหลังก็ตามชื่อใหม่) */
  name: string;
  /** จำนวนรูป/วิดีโอที่เพิ่มในรอบนั้น */
  count: number;
  /** รอบแรกของอัลบั้ม (อัลบั้มยังว่างตอนเพิ่ม) ⇒ "สร้างอัลบั้ม" */
  created: boolean;
  /** รูปตัวอย่างของรอบนั้น ไม่เกิน 5 (การ์ดเรียงแบบ LINE — เกินขึ้น +N) */
  items: { url: string; thumbUrl: string | null; kind: string }[];
}

/**
 * การ์ด "งานใหม่" ในแชทส่วนตัว คนมอบหมาย ↔ ผู้รับผิดชอบ (ChatMessage kind "task") — ผู้ใช้ 30/10/2569:
 * สร้าง/มอบหมายงานจากที่ไหนก็ได้ ให้เจ้าตัวรู้ในแชทด้วย กดการ์ดแล้วไปหน้ารายละเอียดงาน (data/task-cards.ts)
 */
export interface ChatTaskCard {
  taskId: string;
  title: string;
  /** YYYY-MM-DD หรือ ISO — null = ไม่รู้ (อ่านงานไม่ได้ตอนโพสต์) */
  dueDate: string | null;
  link: string;
  /** "work_order" = การ์ดใบแจ้งซ่อม (taskId คือ id ใบงาน) · "purchase_order" = PR/PO (taskId คือ id ใบ) · ไม่มี = การ์ดงาน */
  target?: "work_order" | "purchase_order" | "meeting";
  /** การ์ดนัดประชุม (target "meeting", taskId คือ id ประชุม) — เวลาเป็นเวลาท้องถิ่น "YYYY-MM-DDTHH:mm:ss" */
  meeting?: { start: string; end: string; location: string };
  /** เลขที่ให้คนอ่าน (WO-2569-0064 / T-2569-0012) — การ์ดเก่าไม่มี */
  code?: string;
  /** ป้ายประเภท เช่น PM / อัตโนมัติ / โปรเจกต์ (ผู้ใช้ 2/11/2569 "บอกด้วยว่าใบงานอะไร") — การ์ดเก่าไม่มี */
  tags?: string[];
  /** งานในโปรเจกต์ — ชื่อโปรเจกต์ + ช่วงงาน (ผู้ใช้ 13/11/2569 "ให้มีหัวข้อแบบอยู่ในโปรเจกต์ไหน") · การ์ดเก่า/งานปกติไม่มี */
  project?: { id: string; name: string; section?: string };
  /** ชื่อผู้รับผิดชอบ — การ์ดในห้องกลุ่ม (ห้องโปรเจกต์) ต้องบอกว่างานของใคร · การ์ดในแชทส่วนตัวไม่ใส่ */
  assignees?: string[];
  /** การ์ดคำขออนุมัติ (ห้อง "คำขออนุมัติ" approve-<userId>) — มีปุ่มอนุมัติ/ไม่อนุมัติ · การ์ดงานปกติไม่มี */
  approval?: ChatApprovalInfo;
  /** การ์ด "เสร็จแล้ว รอตรวจ" (ห้องเดียวกัน — ผู้ใช้ 19/11/2569) มีปุ่มผ่าน · การ์ดงานปกติไม่มี */
  review?: ChatReviewInfo;
}

/**
 * งานส่งแล้วรอตรวจ บนการ์ดในห้อง "คำขออนุมัติ" (ผู้ใช้ 19/11/2569 "ให้กดยืนยันในนั้นได้เลย")
 * status/decided* อ่านสดจากงาน/ใบงานจริงตอนโหลดข้อความ (data/approval-status.ts)
 */
export interface ChatReviewInfo {
  /** task = งานบนบอร์ด · work_order = ใบแจ้งซ่อม */
  source: "task" | "work_order";
  submitterId: string;
  submitterName?: string;
  /** รอบที่ส่ง (งาน: completedAt · ใบงาน: reviewSubmittedAt) — ส่งใหม่หลังไม่ผ่าน = การ์ดใหม่ การ์ดเก่าปิด */
  submittedAt: string;
  /** closed = รอบนี้จบไปแล้วทางอื่น (เปิดงานกลับ/ส่งรอบใหม่/งานถูกลบ) */
  status: "pending" | "passed" | "failed" | "closed";
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

/**
 * คำขอเลื่อนบนการ์ดในห้อง "คำขออนุมัติ" (ผู้ใช้ 18/11/2569 "เป็นแชทระบบ กดเลื่อนงานได้เลย")
 * status/decided* อ่านสดจากคำขอจริงตอนโหลดข้อความ (data/approval-cards.ts) ไม่ใช่ค่าที่เก็บตอนโพสต์
 */
export interface ChatApprovalInfo {
  /**
   * task = ขอเลื่อนงานบนบอร์ด · work_order = ขอเลื่อนส่งใบแจ้งซ่อม · expense = ขอเลื่อนบันทึกค่าใช้จ่ายของใบแจ้งซ่อม
   * purchase_order = ขอเลื่อนกำหนดส่ง PR/PO (13/12/2569) — requestId = `${poId}:${เวลาที่ขอ}`
   */
  source: "task" | "work_order" | "expense" | "purchase_order";
  requestId: string;
  requesterId: string;
  requesterName?: string;
  /** YYYY-MM-DD หรือ ISO */
  previousDate: string | null;
  newDate: string;
  reason: string;
  /** งานกลุ่ม: ขอเลื่อนให้ใครบ้าง (ชื่อ) — ไม่มี = เฉพาะคนขอ */
  forNames?: string[];
  /** งานกลุ่ม: จำนวนคนทั้งกลุ่ม (บอก "ทั้งกลุ่ม N คน") */
  memberCount?: number;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
}

/** ห้อง "คำขออนุมัติ" ส่วนตัวของแต่ละคน (data/approval-cards.ts) — id = approve-<userId> */
export const APPROVE_CHANNEL_PREFIX = "approve-";
export const APPROVE_CHANNEL_NAME = "คำขออนุมัติ";
export function isApproveChannelId(id: string): boolean {
  return id.startsWith(APPROVE_CHANNEL_PREFIX);
}

/** ข้อความที่คนพิมพ์/โพสต์ (ไม่ใช่ข้อความระบบ) — นับยังไม่อ่าน เด้งแจ้งเตือน มีเสียง */
export function isUserMessageKind(kind: string): boolean {
  return kind === "text" || kind === "note" || kind === "album" || kind === "task" || kind === "bot" || kind === "ads_proposal";
}

/**
 * กลุ่ม "🤖 Ads Agent" ห้องเดียวต่อบริษัท (modules/ads/data/bot.ts) — id = adsbot-<orgId>
 * สมาชิกกลุ่ม = คนที่กดอนุมัติคำขอปรับ Google Ads ได้ (กดได้ครั้งเดียว คนแรกชนะ)
 * ข้อความของบอท kind "bot" · การ์ดคำขอปรับ kind "ads_proposal"
 * authorId ของบอทไม่ใช่ผู้ใช้จริง (ไม่มี FK) — หน้าจอวาดชื่อ/รูปของบอทเอง
 */
export const ADS_BOT_CHANNEL_PREFIX = "adsbot-";
export const ADS_BOT_AUTHOR = "bot:ads-agent";
export const ADS_BOT_NAME = "🤖 Ads Agent";
export function isAdsBotChannelId(id: string): boolean {
  return id.startsWith(ADS_BOT_CHANNEL_PREFIX);
}

/** ห้อง "🕐 ระบบลงเวลา" ส่วนตัวของแต่ละคน (lib/attendance-chat.ts) — id ขึ้นต้นด้วยนี้ */
export const CLOCK_CHANNEL_PREFIX = "clock-";

/** ห้อง "Keep Memo" (แชทกับตัวเอง แบบ LINE) ของแต่ละคน — id = keep-<userId> (data/keep.ts) */
export const KEEP_CHANNEL_PREFIX = "keep-";
export const KEEP_CHANNEL_NAME = "Keep Memo";
export function isKeepChannelId(id: string): boolean {
  return id.startsWith(KEEP_CHANNEL_PREFIX);
}

/** พื้นที่ Keep ต่อคน (เหมือน LINE) */
export const KEEP_QUOTA_BYTES = 1024 * 1024 * 1024;

export type ChatKeepKind = "text" | "link" | "image" | "video" | "audio" | "file";

/** ของที่เก็บไว้ใน Keep (คลัง) — ของคนเดียว */
export interface ChatKeepItemDTO {
  id: string;
  kind: ChatKeepKind;
  body: string | null;
  attachment: ChatAttachment | null;
  size: number;
  /** มาจากห้องไหน ใครส่ง — null = อัปโหลด/พิมพ์ในห้อง Keep Memo เอง */
  /** messageId = ข้อความต้นฉบับ (กด "ไปที่ข้อความต้นฉบับ" ใน Keep) */
  source: { channelId: string | null; messageId: string | null; label: string | null; authorId: string | null; fromKeepMemo: boolean } | null;
  collectionIds: string[];
  createdAt: string;
}

export interface ChatKeepCollectionDTO {
  id: string;
  name: string;
  count: number;
}

/**
 * ข้อความนี้นับเป็น "ยังไม่อ่าน" ไหม — ปกติเฉพาะข้อความที่คนพิมพ์ (ข้อความระบบเช่น "เพิ่มสมาชิก" ไม่นับ)
 * ยกเว้นห้องระบบลงเวลา ที่ทั้งห้องเป็นข้อความระบบ (เข้า/ออกงาน) — ไม่นับ = ไม่มีตัวเลขแดง ไม่มีใครรู้ว่ามีของใหม่
 */
export function countsAsUnread(kind: string, channelId: string): boolean {
  return isUserMessageKind(kind) || (kind === "system" && channelId.startsWith(CLOCK_CHANNEL_PREFIX));
}

export interface ChatMessageDTO {
  id: string;
  /** ChatMessage.seq (bigint) เป็นสตริง — ใช้เป็น cursor (?after=/?before=) และนับ "อ่านแล้ว" */
  seq: string;
  channelId: string;
  authorId: string;
  /** "text" | "system" | "note" (การ์ดโน้ต — ดู note) | "album" (การ์ดอัลบั้ม — ดู album) */
  kind: string;
  /** kind "note" เท่านั้น — null = โน้ตถูกลบไปแล้ว */
  note?: ChatNotePreview | null;
  /** kind "album" เท่านั้น — null = อัลบั้มถูกลบไปแล้ว */
  album?: ChatAlbumCard | null;
  /** kind "task" เท่านั้น — การ์ดงานใหม่ */
  task?: ChatTaskCard | null;
  /** kind "ads_proposal" เท่านั้น — การ์ดคำขอปรับ Google Ads (ใบเดียวกันทุกคนในกลุ่ม) · null = คำขอถูกลบ */
  adsProposal?: ProposalView | null;
  body: string | null;
  attachments: ChatAttachment[];
  replyTo: ChatReplyPreview | null;
  mentions: string[];
  reactions: ChatReactionDTO[];
  /** รหัสที่เครื่องผู้ส่งสร้าง — ใช้จับคู่ข้อความ "กำลังส่ง" กับของจริงที่ส่งกลับมาทางท่อสด */
  clientId: string | null;
  /** ยกเลิกข้อความแล้ว — เหลือแค่ร่องรอย "ยกเลิกข้อความ" ไม่มีเนื้อหา */
  deleted: boolean;
  /** แก้ไขล่าสุดเมื่อไร (ISO) · ไม่มี = ไม่เคยแก้ */
  editedAt?: string | null;
  /** ข้อความเดิมก่อนแก้แต่ละครั้ง เก่า → ใหม่ */
  edits?: ChatMessageEdit[];
  createdAt: string;
}

/** ข้อความเดิมก่อนถูกแก้ 1 ครั้ง */
export interface ChatMessageEdit {
  /** เวลาที่แก้ (ISO) */
  at: string;
  /** ข้อความก่อนแก้ครั้งนั้น (ว่าง = ก่อนแก้ไม่มีข้อความ มีแต่ไฟล์) */
  body: string;
}

export interface ChatChannelSummary {
  id: string;
  /** "dm" | "group" | "org" */
  type: string;
  name: string | null;
  /** รูปกลุ่ม / รูปห้องรวม (แอดมินตั้งเอง) — null = ไอคอนเดิม */
  avatarUrl: string | null;
  /** กลุ่มประจำแผนก (สมาชิกซิงก์อัตโนมัติ แก้สมาชิกเองไม่ได้) */
  departmentId: string | null;
  memberIds: string[];
  unreadCount: number;
  /** ข้อความที่ยังไม่อ่านซึ่ง @แท็กเรา */
  mentionCount: number;
  pinned: boolean;
  muted: boolean;
  lastMessage: {
    id: string;
    body: string | null;
    authorId: string;
    kind: string;
    attachmentKind: ChatAttachmentKind | null;
    deleted: boolean;
    createdAt: string;
  } | null;
  /** เวลาล่าสุดของห้อง (ข้อความล่าสุด หรือวันสร้างห้อง) — ใช้เรียงรายการ */
  activityAt: string;
  /** ห้องของโปรเจกต์ที่ปิดแล้ว — อ่านย้อนหลังได้ ส่งใหม่ไม่ได้ */
  closed?: boolean;
  /** ห้องนี้อยู่ในหัวข้อโปรเจกต์ (ห้องรวม หรือห้องของโปรเจกต์ในหัวข้อ) — รายการแชทรวมเป็นแถวเดียว + dropdown เลือกห้อง */
  projectGroup?: ChatProjectGroupRef;
}

/** หัวข้อที่ห้องนี้สังกัด (ผู้ใช้ 30/11/2569: "Baanpoolvilla.com" มีแชทเดียว เลือกห้องของแต่ละโปรเจกต์ใต้ชื่อ) */
export interface ChatProjectGroupRef {
  id: string;
  name: string;
  icon?: string;
  /** ชื่อห้องใน dropdown — "ห้องรวม" หรือชื่อโปรเจกต์ */
  room: string;
  general: boolean;
  projectId?: string;
  /** โปรเจกต์ปิดแล้ว (เสร็จ/ยกเลิก) — ห้องยังอยู่ ไว้ท้ายรายการ */
  done?: boolean;
}

export interface ChatChannelMemberDTO {
  userId: string;
  role: "admin" | "member";
}

export interface ChatChannelDetail {
  id: string;
  type: string;
  name: string | null;
  avatarUrl: string | null;
  departmentId: string | null;
  /** ห้อง org ไม่มีรายชื่อสมาชิก (ทุกคนในบริษัท) — ฝั่ง client ใช้รายชื่อทั้งบริษัทแทน */
  members: ChatChannelMemberDTO[];
  /** อ่านถึงข้อความไหนแล้ว ต่อคน — ใช้นับ "อ่านแล้ว N" */
  readSeqs: Record<string, string>;
  announcement: ChatMessageDTO | null;
  /** ผู้ใช้คนนี้จัดการห้องได้ (เปลี่ยนชื่อ, สมาชิก, ปักประกาศ) */
  canManage: boolean;
  /** เปลี่ยนรูปห้องได้ — กลุ่มที่สร้างเอง: เฉพาะคนสร้าง · ห้องรวม/กลุ่มแผนก: แอดมินแชท */
  canChangeAvatar: boolean;
  /** เปลี่ยนชื่อห้องได้ — CEO / ผู้ดูแลสูงสุด / IT ทุกห้อง · คนสร้างห้อง · แอดมินกลุ่ม (กลุ่มที่สร้างเอง) */
  canRename: boolean;
  /** ห้องนี้เป็นห้องแชทของโปรเจกต์ไหน (null = ห้องทั่วไป) */
  projectId?: string | null;
  /** ปิดแล้ว — อ่านย้อนหลังได้ ส่งข้อความใหม่ไม่ได้ (เฉพาะห้องของโปรเจกต์) */
  closed?: boolean;
  /** ปิด/เปิดห้องได้ — ผู้ดูแลโปรเจกต์ / สมาชิก "แก้ได้" / แอดมินห้อง */
  canClose?: boolean;
  /** ลบห้องได้ — ผู้ดูแลโปรเจกต์ / CEO / แอดมินแชท */
  canDelete?: boolean;
}

/** หยุดวันนี้แบบไหน (data/off-today.ts) — name = ชื่อประเภทจากโมดูลบุคคล ใช้เป็นคำอธิบายตอนชี้ */
export interface ChatOffToday {
  kind: "off" | "holiday" | "annual" | "leave";
  name: string;
}

export interface ChatUser {
  id: string;
  name: string;
  avatarUrl: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
}

/** แถวห้องชุดแรกที่เซิร์ฟเวอร์ส่งมากับหน้าแชท (data/first-rows.ts) */
export interface ChatFirstRows {
  items: import("./lib/project-group-rooms").ChannelListItem[];
  users: Record<string, ChatUser>;
}

/** เหตุการณ์ที่ส่งผ่านท่อสด (/api/realtime) */
export type ChatRealtimeEvent =
  | {
      type: "chat.message";
      channelId: string;
      message: ChatMessageDTO;
      /** ไว้ขึ้นแจ้งเตือนในเว็บ (หน้าอื่นที่ไม่ได้โหลดรายชื่อ/ห้องไว้) */
      authorName?: string;
      channelName?: string | null;
      channelType?: string;
    }
  /** ข้อความเดิม (id เดิม) เปลี่ยน เช่น การ์ดคำขอปรับ Google Ads เปลี่ยนสถานะ — แทนที่ ไม่นับยังไม่อ่าน ไม่เด้ง */
  | { type: "chat.message.updated"; channelId: string; message: ChatMessageDTO }
  | { type: "chat.message.deleted"; channelId: string; messageId: string }
  | { type: "chat.reaction"; channelId: string; messageId: string; reactions: ChatReactionDTO[] }
  | { type: "chat.read"; channelId: string; userId: string; lastReadSeq: string }
  | { type: "chat.typing"; channelId: string; userId: string }
  | { type: "chat.channel"; channelId: string }
  /** โน้ตเปลี่ยน (แก้ไข / คอมเมนต์ / ถูกใจ) — preview ใหม่ไว้อัปเดตการ์ดในห้อง */
  | { type: "chat.note"; channelId: string; noteId: string; preview?: ChatNotePreview };

/** สายโทรในแชท (data/calls.ts) — ringing → active → ended | missed | declined */
export interface ChatCallDTO {
  id: string;
  channelId: string;
  callerId: string;
  calleeId: string;
  callerName: string;
  calleeName: string;
  media: "audio" | "video";
  status: "ringing" | "active" | "ended" | "missed" | "declined" | "cancelled";
  createdAt: string;
  answeredAt: string | null;
  endedAt: string | null;
}

/** เหตุการณ์สายโทรทางท่อสด — call.ring ถึงผู้รับ · call.update ถึงทั้งสองฝั่ง (รับ/วาง/ปฏิเสธ) */
export type ChatCallRealtimeEvent = { type: "call.ring"; call: ChatCallDTO } | { type: "call.update"; call: ChatCallDTO };

export const CHAT_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "✅", "🎉"] as const;

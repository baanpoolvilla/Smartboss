import { create } from "zustand";
import { users, getUser, isOwner, departments } from "@/modules/report_task/lib/directory";
import { canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import { extractMentionedIds, mentionMarkersToPlainText } from "@/modules/report_task/lib/report-feed-rich-text";
import { taggedUserIds } from "@/modules/report_task/lib/report-feed-mentions";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useActivityLogStore } from "@/modules/report_task/store/activity-log-store";
import { useStickerStore } from "@/modules/report_task/store/sticker-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { uuid } from "@/modules/report_task/lib/uuid";
import { legacyRoundsFromCutoffs } from "@/modules/report_task/lib/submission-rounds";
import { submissionRoundChangeNotices } from "@/modules/report_task/lib/submission-round-notify";
import { forgetUnsentPost, rememberUnsentPost } from "@/modules/report_task/lib/report-outbox-storage";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";

/** Rooms created at/after this pick their `feedViewMode` once in the
 * create-room dialog and can't change it afterward (see that field's own
 * comment); rooms from before stay fully editable in room-settings-sheet.tsx
 * — an explicit cutoff instead of a boolean flag so it needs no migration
 * of existing data, and reads directly off `createdAt`, which every topic
 * already has. */
export const FEED_VIEW_MODE_LOCK_CUTOFF = "2026-08-25T00:00:00.000Z";

export interface ReportPostSection {
  id: string;
  heading: string;
  bullets: string[];
}

export interface ReportPostImage {
  id: string;
  /** Uploaded image (or video, see `mime`) path from /api/uploads. */
  url?: string;
  /** Legacy inline data-URL image (pre-upload-endpoint / seed demo images) —
   * prefer `url ?? dataUrl` when rendering. */
  dataUrl?: string;
  name: string;
  /** Real MIME type from the server's magic-byte sniff (see /api/report-task/uploads).
   * Undefined = image (every attachment was one before video support existed,
   * so old rows have no reason to carry this) — `mime?.startsWith("video/")`
   * is the one check every render site needs to pick `<video>` over `<img>`. */
  mime?: string;
  /** Byte size from the upload response — undefined for anything attached
   * before this was threaded through (old posts). Only used when someone
   * saves the attachment into the room's actual document library ("เอกสาร
   * ของห้องนี้" / company-files) — that write needs a real size, unlike
   * rendering a thumbnail which doesn't care. */
  size?: number;
  /** Which named album (see ReportAlbum) this image is curated into, if any —
   * same LINE-style split as a regular chat photo vs. one explicitly saved
   * to a Keep album. The image always stays attached to its post/reply
   * either way; this only decides whether it's *also* organized into one of
   * the room's albums (report-topic-panels.tsx's "ไฟล์" tab). Undefined
   * means "not in any album" — just view it in the post, nothing curated. */
  albumId?: string;
  /** ภาพหน้าแรกของ pdf/word/excel/ppt ที่ server สร้างให้ตอนอัปโหลด (ดู
   * generate-doc-thumbnail.ts) — ไม่มีเสมอไป (แปลงไม่สำเร็จ/ยังไม่ติดตั้ง
   * soffice บนเซิร์ฟเวอร์/ไฟล์ชนิดที่ดูเป็นภาพไม่ได้จริง เช่น zip/txt) ไม่มี
   * = แสดงเป็นการ์ดไอคอนแทน ไม่เกี่ยวกับรูปภาพจริง (kind "image") ซึ่งใช้
   * `url`/`dataUrl` ของตัวเองแสดงตรง ๆ อยู่แล้ว */
  thumbUrl?: string;
  /** สติกเกอร์ของบริษัท (components/sticker-panel.tsx) — แสดงเป็นรูปลอยไม่มีกรอบ ไม่เปิดตัวดูรูป */
  sticker?: boolean;
}

/** A named photo collection scoped to one room — e.g. "ทริปดูงาน ส.ค." — so a
 * room's saved photos read as organized folders instead of one giant flat
 * roll. Membership lives on each image (`ReportPostImage.albumId`), not
 * here, so deleting an album never has to touch every post that referenced
 * it — those images just fall back to "not in any album". */
export interface ReportAlbum {
  id: string;
  topicId: string;
  name: string;
  createdAt: string;
  createdBy: string;
  /** รูป/คลิปที่อยู่ในอัลบั้มโดยไม่ได้มาจากโพสต์ — อัปโหลดเข้าอัลบั้มตรง หรือเลือกไฟล์จากไฟล์บริษัทของห้อง
   * (ผู้ใช้ 31/10/2569 "จะเพิ่มรูปในอัลบั้มแล้วเพิ่มไม่ได้") · รูปจากโพสต์ยังผูกด้วย ReportPostImage.albumId เหมือนเดิม
   * ไม่มี = อัลบั้มเก่า ไม่มีรูปแบบนี้ · ลบอัลบั้ม = รายการพวกนี้หายไปด้วย (ไฟล์จริงยังอยู่ที่ /api/files) */
  items?: ReportAlbumItem[];
}

export interface ReportAlbumItem extends ReportPostImage {
  addedBy: string;
  addedAt: string;
}

/**
 * A link somebody deliberately kept for the room — the counterpart to the
 * "ลิงก์" filter's automatic list, which is only ever a regex sweep over post
 * text and so can't be named, ordered, or found again once the post scrolls
 * away ("แปะแล้วหาทีหลังไม่เจอ").
 *
 * Lives here rather than in its own Prisma table on purpose: everything else
 * a room owns (posts, albums, the rooms themselves) is already one
 * server-synced JSON store shared across teammates (apiKey "report-feed"), so
 * a pinned link inherits that sync, that org scoping, and that backup path
 * for free — and none of it needs a migration. Visibility follows the room:
 * a link is only reachable through a room the viewer can already open.
 */
export interface ReportPinnedLink {
  id: string;
  topicId: string;
  url: string;
  /** What the pinner called it — e.g. "แบบแปลน Drive". Falls back to the URL
   * when they didn't bother naming it. */
  title: string;
  createdAt: string;
  createdBy: string;
}

export interface ReportPostReply {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  /** Same idea as ReportPost.unreadFor, one level down — who hasn't seen this
   * particular reply yet. Drives the "ข้อความใหม่" divider in the replies
   * list (see ReportCard) the same way it drives the one in the post feed.
   * Absent on a reply from before this existed — treated as "everyone's
   * read it" rather than crashing every `.includes()` call site, same
   * normalization reasoning ReportPost's own array fields get. */
  unreadFor?: string[];
  /** Set once the reply's own text/images have been changed after posting —
   * same "· แก้ไขแล้ว" tag the post itself already carries (editedAt), just
   * one level down. Undefined/null = never edited. */
  editedAt?: string | null;
  /** emoji -> userIds who reacted with it, same shape as ReportPost.reactions
   * — Teams lets you react to an individual reply, not just the post itself. */
  reactions?: Record<string, string[]>;
  images?: ReportPostImage[];
  /** A quick "flag this reply" color tint (e.g. red = urgent) — not per-character text highlighting, just a whole-reply marker. */
  highlightColor?: string;
  /** The specific reply this one is answering, if any — replies stay a flat
   * list (not a real tree) with a quoted reference shown above the body,
   * same shape as Teams' "reply to a message" instead of deep nesting. */
  replyToId?: string;
  /** เปิดความคิดเห็นนี้เป็นงานแล้ว — เหมือน ReportPost.linkedTaskId กดอีกครั้งไปงานเดิม ไม่สร้างซ้ำ */
  linkedTaskId?: string;
  /**
   * ความคิดเห็นนี้คือ "การ์ดงาน" ที่ระบบลงให้ตอนเปิดงานจากโพสต์/ความคิดเห็น (ผู้ใช้ 8/11/2569 แบบ Planner ใน Teams)
   * title = ชื่อตอนสร้าง (ใช้เมื่อหางานไม่เจอ) · การ์ดแสดงข้อมูลสดจากรายการงาน (report-task-card.tsx)
   */
  taskCard?: { taskId: string; title: string };
}

export interface ReportPostFields {
  title: string;
  sections: ReportPostSection[];
  images: ReportPostImage[];
  /** Which curated ReportTag ids this post is filed under — see
   * report-tag-store.ts. A post can carry more than one (e.g. "ด่วน" +
   * "งานลูกค้า A"), unlike topicId which is single-select. Empty array, not
   * undefined, when untagged — every ReportPost has always had `[]`-shaped
   * array fields (images, replies, ...) rather than optional ones, so
   * `.some()`/`.length` callers never need an `?? []` guard. */
  tagIds: string[];
}

export interface ReportPost extends ReportPostFields {
  id: string;
  /** โพสต์ย่อ (FEED_WINDOW=1, lib/feed-index.ts) — ยังไม่มีเนื้อหา ห้ามวาดเป็นการ์ด · ปิดสวิตช์ = ไม่มีวันเจอ */
  light?: true;
  topicId: string;
  authorId: string;
  createdAt: string;
  editedAt: string | null;
  pinned: boolean;
  savedBy: string[];
  unreadFor: string[];
  /** emoji -> userIds who reacted with it */
  reactions: Record<string, string[]>;
  replies: ReportPostReply[];
  /** Set once someone opens this post as a Task (see report-card.tsx) — lets
   * the card show "เปิดงานที่เชื่อมไว้" instead of "สร้างเป็นงาน" the next time,
   * so a post never spawns two duplicate tasks by accident. */
  linkedTaskId?: string;
  /** Which submission round (see SubmissionRound) the poster said this was
   * for — set by the composer's round picker when a room has 2+ rounds
   * running that day (Phase 1.1). undefined for every post made before this
   * field existed, or in a room with only one round that day: compliance/
   * badge code falls back to guessing from `createdAt` against each round's
   * deadline (see `attributePostToRound` in lib/submission-rounds.ts) rather
   * than requiring it. */
  roundId?: string;
  /** The round's own "HH:mm" cutoff *at the moment this post was submitted*
   * — a snapshot, not a live lookup. Badge/lateness code (report-card.tsx's
   * isLateForRound) compares `createdAt` against this instead of the round's
   * *current* time whenever it's set, so editing a round's schedule later
   * never silently re-judges old posts as late/on-time that weren't at the
   * time they were actually sent. undefined for every post made before this
   * field existed (or with no `roundId`) — those still fall back to the
   * round's live time, same as always; there's no historical value to
   * recover for them. */
  roundTimeAtSubmission?: string;
  /** Set by the composer's "ไม่นับเป็นการส่ง daily" toggle — a real post
   * (shows in the feed like any other, can still be tagged/opened as a
   * task/etc.) that the poster explicitly marked as not fulfilling that
   * day's round obligation — a casual update, a question, a heads-up that
   * isn't "the report" itself. Compliance (postsForDay in
   * report-feed-compliance.ts) and the per-post ตรงเวลา/สาย badge both skip
   * a post with this set, same as if it had never been posted at all for
   * scoring purposes. undefined/false for every normal post. */
  excludeFromSubmission?: boolean;
  /**
   * รีพอตส่งย้อนหลังของวันที่ลืม หลัง CEO อนุมัติคำร้อง "ขอส่งย้อนหลัง" (report-retro.ts) — ส่งผ่านปุ่ม
   * "ส่งย้อนหลัง" ในห้องเท่านั้น · คู่กับ excludeFromSubmission = true (ไม่นับเป็นรีพอตของวันที่โพสต์)
   * แต่นับเป็นรีพอตของ `day`/`roundId` · ตัวหักคะแนนเชื่อเฉพาะโพสต์ที่ตรงกับคำร้องที่อนุมัติจริงและส่งก่อน
   * 23:59 วันตัดรอบเกรด (acceptRetroPosts)
   */
  retroFor?: { requestId: string; day: string; roundId: string };
  /**
   * Owner-only override that suppresses the ตรงเวลา/สาย badge on a post
   * that's genuinely a legitimate submission but got wrongly branded "ส่งช้า"
   * — typically an old post from before `roundTimeAtSubmission` existed,
   * re-judged against a room's round time after it was edited (see that
   * field's own comment). Deliberately NOT the same as `excludeFromSubmission`:
   * that drops a post out of counting toward the round entirely, which turns
   * the day "ขาดส่ง" (missing) if nothing else satisfies it — the opposite of
   * what's wanted here. This keeps the post counting as a normal, satisfying
   * submission (report-feed-compliance.ts's dayComplianceStatus/
   * roundComplianceStatus treat it as on-time), just without the late label
   * anywhere it'd otherwise show (the post card, the dashboard's late tally).
   * Owner-gated (not the post's own author) because it's correcting the
   * record, not opting out of an obligation. undefined/false for every post.
   */
  lateBadgeHidden?: boolean;
  /**
   * Scored stickers (same set as Kanban's — see data/stickers.ts /
   * useStickerStore, edited in one place from settings) a lead handed the
   * POST'S AUTHOR — deliberately separate from `reactions` above, which is
   * an unscored, anyone-can-click emoji toggle with no consequence. Only the
   * top-level post can carry these, never a reply ("การตอบคอมเม้นจะไม่มีการ
   * หักคะแนนทั้งสิ้น") — a reply has no single obvious person to score
   * against the way a post's author does. Defaults to `[]` like every other
   * array field on this type (see `tagIds`'s own note on why undefined isn't
   * used). Points apply to `authorId` ("คนที่โพสต์รายงานนั้น"), not to
   * whoever reacted.
   */
  /** targetUserId = คนที่ได้/โดนคะแนน (หัวหน้าเลือกตอนส่ง) · ไม่มี = เจ้าของโพสต์ (ของเก่าก่อนเลือกคนได้) */
  stickerReactions: { id: string; stickerId: string; byUserId: string; createdAt: string; targetUserId?: string }[];
}

/** A daily submission window (e.g. "เช้า" due 09:00) a room can require reports by. */
export interface ReportCutoff {
  id: string;
  label: string;
  /** "HH:mm", 24h */
  time: string;
  /**
   * Overrides the room's blanket `minImages` for posts made during this
   * round specifically (e.g. เช้า needs 2 photos, เย็น is a text-only
   * check-in) — undefined means "follow the room default". 0 explicitly
   * means "no photo needed this round", distinct from "follow the default".
   */
  minImages?: number;
}

export interface SubmitterRule {
  /** everyone = ทุกคนที่เห็นห้อง (canSeeReportTopic) — ค่าเริ่มต้น เท่าพฤติกรรมเดิม */
  mode: "everyone" | "groups" | "departments" | "people";
  /** ใช้เมื่อ mode = groups — อ้าง SubmitterGroup */
  groupIds?: string[];
  /** ใช้เมื่อ mode = departments */
  departmentIds?: string[];
  /** ใช้เมื่อ mode = people */
  userIds?: string[];
  /** เพิ่มรายคน "ทับ" ทุก mode */
  addUserIds?: string[];
  /** ตัดรายคน "ทับ" ทุก mode */
  removeUserIds?: string[];
}

/** 1 รอบส่งของห้อง — ใคร + กี่โมง + วันไหน + รูปกี่ใบ มัดในก้อนเดียว. "คนละเวลา" = คนละรอบ */
export interface SubmissionRound {
  id: string;
  label: string;
  /** "HH:mm" เวลาปิดรอบ — เลยจากนี้ = สาย */
  time: string;
  /** 0=อา..6=ส · undefined/ว่าง = ทุกวัน · ไม่ใช้ร่วมกับ dayOfMonth (มีค่าใดค่าหนึ่ง) */
  weekdays?: number[];
  /** รอบรายเดือน — ค่าวันที่ (เช่น 30 สำหรับ "Monthly Report") แทนที่จะเป็นวันใน
   * สัปดาห์ ชนะ `weekdays` เมื่อมีทั้งคู่ (ไม่ควรตั้งพร้อมกันจริง — ตัวแก้ไข
   * UI บังคับเลือกอย่างใดอย่างหนึ่ง) เดือนที่ไม่มีวันที่นี้ (เช่น 30 ในเดือน
   * กุมภาพันธ์) ตกไปที่วันสุดท้ายของเดือนแทนเสมอ ("ทุกวันที่ 30 เลย จะมีแค่
   * เดือนกุมภาที่ 28-29 แล้วแต่ปี") ดู roundRunsOnDay ในตัวคำนวณจริง */
  dayOfMonth?: number;
  /** ต่อรอบ · undefined = ไม่บังคับแนบรูปในรอบนี้ (ไม่มี default ระดับห้องแล้ว) */
  minImages?: number;
  /** ISO ของตอนที่รอบนี้ถูกสร้าง — ตัวตัดสินใช้กันไม่ให้ตัดสิน "พลาดส่ง" ย้อนหลัง
   * ไปถึงวันก่อนรอบนี้เกิด (วันนั้นไม่มีทางรู้ด้วยซ้ำว่ามีข้อกำหนดนี้อยู่). undefined
   * (รอบเก่าก่อนมีฟิลด์นี้) = ไม่กันย้อนหลัง เดินพฤติกรรมเดิม. ดู roundRunsOnDay. */
  createdAt?: string;
  submitters: SubmitterRule;
  /**
   * หัวข้อที่รายงานของรอบนี้ต้องมี (11/11/2569) — ว่าง/undefined = ไม่ตรวจรูปแบบ โพสต์ได้เหมือนเดิม
   * มีค่า = ช่องโพสต์ตรวจว่าข้อความมีบรรทัดหัวข้อครบทุกข้อ ไม่ครบโพสต์เป็นรายงานของรอบนี้ไม่ได้
   * (lib/report-format.ts) · รอบที่ตั้งหัวข้อไว้ไม่มีช่องติ๊ก "ไม่ใช่รีพอตของวันนี้" และการแก้ไขโพสต์ก็ถูกตรวจ (12/11/2569)
   * โพสต์เก่าที่ติ๊กไว้ก่อนตั้งหัวข้อ ยังคงไม่ถูกตรวจ
   */
  requiredTopics?: string[];
  /** บังคับสีสถานะ 🔴🟡🟢 หน้าหัวข้อ — undefined นับเป็น true (ค่าเริ่มต้นเมื่อรอบมี requiredTopics) */
  requireStatusColor?: boolean;
}

/** กลุ่มผู้ส่งที่ตั้งเอง ใช้ซ้ำข้ามห้องได้ — นิยามจาก "หน้าที่ส่ง" ไม่ใช่ผังองค์กร */
export interface SubmitterGroup {
  id: string;
  name: string;
  userIds: string[];
}

/**
 * Who can see/post in a room. Undefined (or both fields empty) = everyone —
 * matches how every topic behaved before this existed, so old/persisted
 * topics with no `visibility` stay open rather than silently locking out.
 */
export interface ReportTopicVisibility {
  /** Restrict to these departments (by id) — empty/undefined = no department gate. */
  departmentIds?: string[];
  /** Restrict to department heads + the owner, regardless of department. */
  managerOnly?: boolean;
  /** Restrict to these specific people (by user id) — combinable with nothing else; picking this mode clears department/managerOnly. */
  userIds?: string[];
  /** Extra individuals let in on top of `departmentIds` — e.g. a designer looped into an engineering-only room without opening it to all of design. Only meaningful alongside `departmentIds`. */
  extraUserIds?: string[];
  /** Members who can see/post in this room but aren't held to its posting schedule — e.g. someone just looped in to observe/advise. Excluded from `mustReportToTopic` (see permissions.ts), so compliance tracking (ตรงเวลา/สาย/ไม่ส่ง) never counts them. Always a subset of who the room's other visibility rules already let in. */
  exemptUserIds?: string[];
}

export interface ReportTopic {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  /** Minimum photos required per post by default (0 = not required) — a room can require 2-3, not just "any". */
  minImages: number;
  cutoffs: ReportCutoff[];
  visibility?: ReportTopicVisibility;
  /** Key into the icon picker's option list (see report-feed-sidebar.tsx) — unset falls back to a department-derived icon, then a plain hash. */
  icon?: string;
  /** A custom uploaded logo (data URL) — wins over `icon` when both are set. */
  logoUrl?: string;
  /** User ids who've starred this room — per-person, like `savedBy` on a post; a starred room pins to its own section at the top of the sidebar for that viewer only. */
  favoritedBy?: string[];
  /** Id of the topic this one nests directly under, Teams-style (team >
   * channel) — undefined means this is itself a top-level topic. Up to 3
   * tiers total (top-level > sub-topic > sub-of-sub) — a topic at the 3rd
   * tier can't itself become a parent (see topic-sidebar.tsx's
   * `parentOptions`, filtered by computed depth, not just "has no parent"). */
  parentId?: string;
  /** Deprecated, no longer read by anything (see `isCategory` below) — kept
   * only so a value saved on an older topic doesn't get silently dropped by
   * a save that touches other fields. Used to be a per-topic opt-out that
   * let a parent-with-children stay postable; removed after it caused real
   * confusion (a topic meant purely as a category still opened as a live,
   * postable room by default). */
  allowDirectPost?: boolean;
  /** Set once, at creation, for a topic made via "ห้องใหม่แยกอิสระ" — makes
   * it an organizing category forever, never clickable/postable itself, even
   * before it has any sub-topics yet (see topic-sidebar.tsx's canOpenDirectly).
   * A sub-topic never gets this (it can't have children of its own, so
   * there's nothing for it to organize). Topics created before this field
   * existed don't have it either — those stay usable standalone rooms as
   * they always were; this only governs topics created from here on. */
  isCategory?: boolean;
  /** User ids who've hidden this sub-topic from their own sidebar tree — Teams' "hide channel", per-viewer like `favoritedBy`. Still reachable through its parent's channel list (see report-topic-children-panel.tsx) to toggle back on; only affects the tree render, not visibility/access. */
  hiddenBy?: string[];
  /** Optional one-line blurb — "what this room is about", shown under its name in the header. Teams calls this a team/channel description; purely informational, no effect on permissions or behavior. */
  description?: string;
  /** Manual sort position within its sibling group (same `parentId`), set by
   * dragging/reordering in topic-sidebar.tsx's reorder mode — lower sorts
   * first. Undefined (every topic before this existed, and any topic never
   * touched by reorder) falls back to `createdAt` order, so nothing needs a
   * migration to keep its current position. */
  order?: number;

  // --- Phase 6 settings (all optional/backward-compatible — undefined means
  // "today's existing behavior", never a breaking default). ---

  /** Who can start a new post — undefined/"everyone" (today's behavior) or "managersOnly" for announcement/policy rooms. */
  postPermission?: "everyone" | "managersOnly";
  /** Read-only room — the reply box hides for everyone, existing replies stay visible. */
  commentsDisabled?: boolean;
  /** Which weekdays (0=Sun..6=Sat) count toward the posting schedule — undefined/empty = every day (today's behavior, incl. weekends). */
  requiredWeekdays?: number[];
  /** Starter sections (heading only, no bullets) the composer prefills for a brand-new post here — undefined = the composer starts blank (today's behavior). */
  postTemplateSections?: { heading: string }[];
  /** How many days a photo stays in the "ไฟล์" tab's rolling window — undefined = the app-wide default (FILES_TAB_WINDOW_DAYS). */
  filesRetentionDays?: number;
  /** How this room's posts are laid out — "stream" ("Openchat", chat-log,
   * default) or "threads" ("Thread", forum thread list) — a room-wide
   * setting, not a per-viewer preference: everyone in the room sees the
   * same layout. For a room created before FEED_VIEW_MODE_LOCK_CUTOFF this
   * is still editable anytime from room-settings-sheet.tsx (grandfathered —
   * see that file's own comment); for a room created at/after it, this was
   * chosen once in the create-room dialog (topic-sidebar.tsx) and the
   * settings sheet only displays it read-only. Undefined = "stream", same
   * as every room before this setting existed. */
  feedViewMode?: "stream" | "threads";
  /** Archived rooms drop out of the sidebar tree and topic pickers but keep
   * their data — recoverable (toggle off), unlike `removeTopic`. */
  archived?: boolean;
  /** Per-room override of the report reminder — binary in the UI
   * (room-settings-sheet.tsx's switch), not a custom time: `undefined` =
   * follow the company-wide lead-time lists (reminder-settings-store.ts's
   * `report.leadMinutes`/`weeklyLeadMinutes`/`monthlyLeadMinutes`, per round
   * frequency), `0` = muted, this room never reminds. Any other stored value
   * is a leftover from before the per-room custom-minutes picker was removed
   * (redundant with the company-wide setting) — reminder-sweep.ts still
   * honors it as a single custom lead time if present, but the UI no longer
   * offers a way to set one. */
  remindBeforeCutoffMinutes?: number;
  /** Notify the room's managers once a cutoff round closes, summarizing who
   * was late/missing — saved for whenever the delivery sweep lands; not
   * wired to send anything yet. */
  notifyManagerSummary?: boolean;
  /** Per-viewer "which posts in this room notify me" — undefined = "all" (today's behavior). Same per-viewer-map shape as `hiddenBy`/`favoritedBy`. Saved for whenever notification delivery reads it; doesn't suppress anything yet. */
  notifyPreference?: Record<string, "all" | "mentions" | "off">;
  /** รอบส่ง — คนต้องส่ง+เวลา+วัน แยกจาก visibility. undefined/ว่าง = ห้องนี้ไม่มีใครต้องส่ง (ไม่หัก/ไม่นับ). ถ้าไม่มี ใช้ path เดิม (cutoffs+requiredWeekdays+exemptUserIds). */
  submissionRounds?: SubmissionRound[];
  /** "HH:mm" — เลยเวลานี้แล้วห้ามส่งรายงานของ "วันนี้" อีกเลย (ปุ่มส่งถูกปิด
   * จริง ไม่ใช่แค่ขึ้นป้าย "ส่งช้า" แบบ `submissionRounds[].time`) รีเซ็ตให้
   * ส่งได้ใหม่ทุกเที่ยงคืน. undefined = ไม่ปิดรับเลย (พฤติกรรมเดิม). ถูก
   * override ทั้งบริษัทเมื่อ `ReportSubmissionLockSettings.useGlobalCutoff`
   * เปิดอยู่ (เว้นแต่ห้องนี้ตั้ง `hardCutoffExemptFromGlobal`) — ดู
   * `effectiveHardCutoffTime` ใน report-cutoff.ts. */
  hardCutoffTime?: string;
  /** Opts this room out of the company-wide `useGlobalCutoff` lock — while
   * the global toggle is on, every other room ignores its own
   * `hardCutoffTime` in favor of the shared one, but a room with this set
   * always uses its own (undefined = no lock at all for this room, even
   * while every other room is locked). Meaningless while the global toggle
   * is off — every room already uses its own `hardCutoffTime` then. */
  hardCutoffExemptFromGlobal?: boolean;
}

/**
 * Repairs a `report-feed` slice coming off the server before it reaches the
 * store.
 *
 * Every array field on ReportPost/ReportTopic is declared non-optional on
 * purpose (see ReportPostFields' own comment) so call sites can write
 * `post.tagIds.includes(...)` with no `?? []` guard — roughly forty of them
 * do. That contract holds for anything this store writes itself, but the
 * server row is just whatever JSON was last PUT to the `report-feed` key,
 * and a writer outside this file can leave a field out entirely: the demo
 * seeding script (scripts/seed-report-task-demo.ts) built its post rows
 * without `tagIds`, which took the whole รายงาน page down with "Cannot read
 * properties of undefined (reading 'includes')" thrown from ReportCard's tag
 * lookup — one bad row is enough, since it crashes during render and the
 * route's error boundary replaces the entire page.
 *
 * Normalizing on the way in fixes every such call site at once and, unlike
 * patching them one by one, also repairs rows already sitting in the
 * database. Field-by-field rather than a blanket cast — a missing array must
 * become `[]`, and an existing one must be left exactly as it is.
 */
export function normalizeReportFeedSlice(slice: {
  topics?: ReportTopic[];
  posts?: ReportPost[];
  albums?: ReportAlbum[];
  pinnedLinks?: ReportPinnedLink[];
  submitterGroups?: SubmitterGroup[];
}): { topics: ReportTopic[]; posts: ReportPost[]; albums: ReportAlbum[]; pinnedLinks: ReportPinnedLink[]; submitterGroups: SubmitterGroup[] } {
  return {
    topics: (slice.topics ?? []).map((t) => {
      const normalized = { ...t, minImages: t.minImages ?? 0, cutoffs: t.cutoffs ?? [] };
      // Auto-migrate legacy cutoffs/requiredWeekdays rooms to real
      // submissionRounds on the way in — see docs/report-room-unify-
      // submission-rounds-spec.md. Idempotent: only fires while
      // submissionRounds is still empty, so a room that already migrated
      // (or was created with rounds directly) is left untouched.
      if ((normalized.submissionRounds?.length ?? 0) === 0 && normalized.cutoffs.length > 0) {
        return { ...normalized, submissionRounds: legacyRoundsFromCutoffs(normalized) };
      }
      return normalized;
    }),
    posts: (slice.posts ?? []).map((p) => ({
      ...p,
      sections: p.sections ?? [],
      images: p.images ?? [],
      tagIds: p.tagIds ?? [],
      savedBy: p.savedBy ?? [],
      unreadFor: p.unreadFor ?? [],
      reactions: p.reactions ?? {},
      stickerReactions: p.stickerReactions ?? [],
      replies: (p.replies ?? []).map((r) => ({
        ...r,
        images: r.images ?? [],
        reactions: r.reactions ?? {},
      })),
    })),
    albums: slice.albums ?? [],
    pinnedLinks: slice.pinnedLinks ?? [],
    submitterGroups: slice.submitterGroups ?? [],
  };
}

/** True for a room whose one-time create-dialog pick actually landed on
 * "Openchat" (see FEED_VIEW_MODE_LOCK_CUTOFF) — a room from before that
 * cutoff defaulting to `feedViewMode: undefined` is just an ordinary
 * grandfathered "stream" room, not a deliberate Discord-style pick, so it
 * keeps the original ReportCard rendering instead of switching to
 * OpenchatFeed underneath it. */
export function isOpenchatTopic(topic: Pick<ReportTopic, "feedViewMode" | "createdAt">): boolean {
  return topic.feedViewMode !== "threads" && topic.createdAt >= FEED_VIEW_MODE_LOCK_CUTOFF;
}

export const topicColors = [
  "var(--chart-blue)",
  "var(--chart-violet)",
  "var(--chart-orange)",
  "var(--chart-amber)",
  "var(--chart-green)",
  "var(--chart-pink)",
  "var(--chart-red)",
];

const nextId = (prefix: string) => `${prefix}-${uuid()}`;

/** Drops `userId` from every reply's `unreadFor` in one post's replies —
 * shared by markTopicRead/markPostsRead so opening a room/post clears the
 * in-thread "ข้อความใหม่" divider the same moment it clears the post-level
 * unread signal, not on some separate action nobody triggers. */
function clearReplyUnread(replies: ReportPostReply[], userId: string): ReportPostReply[] {
  return replies.map((r) => (r.unreadFor?.includes(userId) ? { ...r, unreadFor: r.unreadFor.filter((id) => id !== userId) } : r));
}

// "ทั่วไป" ships as a parent (Teams-style "team") with one sub-topic out of
// the box — a bare parent with no children would let someone post straight
// into it (isParentTopic only kicks in once a child exists), and it gives
// every fresh workspace a working example of the hierarchy instead of an
// empty flat list.
const defaultTopics: ReportTopic[] = [
  { id: "topic-general", name: "ทั่วไป", color: topicColors[0]!, createdAt: "2026-01-01T00:00:00.000Z", minImages: 0, cutoffs: [] },
  { id: "topic-general-announce", name: "ประกาศทั่วไป", color: topicColors[1]!, createdAt: "2026-01-01T00:00:00.000Z", minImages: 0, cutoffs: [], parentId: "topic-general" },
];

interface ReportFeedStore {
  topics: ReportTopic[];
  posts: ReportPost[];
  albums: ReportAlbum[];
  pinnedLinks: ReportPinnedLink[];
  submitterGroups: SubmitterGroup[];
  /** True once ServerStoreSync's initial GET has resolved. */
  loaded: boolean;
  addTopic: (data: {
    name: string;
    color?: string;
    icon?: string;
    logoUrl?: string;
    parentId?: string;
    description?: string;
    visibility?: ReportTopicVisibility;
    feedViewMode?: "stream" | "threads";
    isCategory?: boolean;
    /** Who created it, for the activity log — undefined skips logging (e.g. seed/demo data). */
    byUserId?: string;
  }) => string;
  removeTopic: (id: string, byUserId?: string) => void;
  /** Repositions a topic in the sidebar's manual order — sets `parentId`
   * (undefined = becomes a standalone top-level topic) and `order`, then logs
   * the move to the activity feed. Used by topic-sidebar.tsx's drag-reorder mode. */
  moveTopic: (id: string, patch: { parentId?: string; order: number }, byUserId: string) => void;
  updateTopicSettings: (
    id: string,
    patch: {
      name?: string;
      color?: string;
      icon?: string;
      logoUrl?: string;
      minImages?: number;
      cutoffs?: ReportCutoff[];
      visibility?: ReportTopicVisibility;
      parentId?: string;
      description?: string;
      postPermission?: ReportTopic["postPermission"];
      commentsDisabled?: boolean;
      requiredWeekdays?: number[];
      postTemplateSections?: { heading: string }[];
      filesRetentionDays?: number;
      feedViewMode?: "stream" | "threads";
      archived?: boolean;
      remindBeforeCutoffMinutes?: number;
      notifyManagerSummary?: boolean;
      submissionRounds?: SubmissionRound[];
      order?: number;
      hardCutoffTime?: string;
      hardCutoffExemptFromGlobal?: boolean;
    }
  ) => void;
  /** Per-viewer notification preference for one room — same "map keyed by
   * userId" pattern as toggleHiddenTopic/toggleFavoriteTopic. */
  setNotifyPreference: (topicId: string, userId: string, pref: "all" | "mentions" | "off") => void;
  addPost: (
    topicId: string,
    authorId: string,
    data: ReportPostFields & { roundId?: string; roundTimeAtSubmission?: string; excludeFromSubmission?: boolean; retroFor?: ReportPost["retroFor"] }
  ) => void;
  editPost: (postId: string, data: ReportPostFields & { roundId?: string; excludeFromSubmission?: boolean }) => void;
  removePost: (id: string) => void;
  /** Records which Task a post was opened/converted into (see report-card.tsx's "เปิดเป็นงาน"). */
  setPostLinkedTask: (postId: string, taskId: string) => void;
  setReplyLinkedTask: (postId: string, replyId: string, taskId: string) => void;
  /** ลงการ์ดงานในเธรดของโพสต์ (ตอบกลับความคิดเห็นต้นทางถ้าเปิดจากความคิดเห็น) — ไม่แจ้งเตือนเพิ่ม (ผู้รับงานได้แจ้งเตือนงานแล้ว) */
  addTaskCardReply: (postId: string, authorId: string, task: { id: string; title: string }, replyToId?: string) => void;
  /** Moves an already-posted image in or out of an album after the fact
   * (the "ไฟล์" tab's one-tap save) — searches the post's own images and
   * every reply's images, since the caller only knows the image id, not
   * which of those it lives in. */
  setImageAlbum: (postId: string, imageId: string, albumId: string | undefined) => void;
  toggleReaction: (postId: string, emoji: string, userId: string) => void;
  /** Hands the POST's author a scored sticker (same set Kanban uses, see
   * useStickerStore) — owner-only at the call site, same gate Kanban's own
   * sticker button uses (isOwner). Unlike toggleReaction this isn't a toggle:
   * every click is its own discrete "call it out" event, so the same sticker
   * can be handed out more than once (mirrors task-store's addReaction). */
  addStickerReaction: (postId: string, stickerId: string, byUserId: string, targetUserId?: string) => void;
  removeStickerReaction: (postId: string, reactionId: string, byUserId: string) => void;
  addReply: (
    postId: string,
    authorId: string,
    body: string,
    extra?: { images?: ReportPostImage[]; highlightColor?: string; replyToId?: string }
  ) => void;
  /** Edits an existing reply's own text/images in place (own replies only —
   * gated in the UI, same as editPost) and stamps editedAt. */
  editReply: (postId: string, replyId: string, data: { body: string; images?: ReportPostImage[] }) => void;
  /** Removes a reply outright — its own replyToId quotes still resolve to
   * "ความคิดเห็นที่ถูกลบ" (see report-reply.tsx), same as a deleted quoted post. */
  deleteReply: (postId: string, replyId: string) => void;
  toggleReplyReaction: (postId: string, replyId: string, emoji: string, userId: string) => void;
  togglePin: (postId: string) => void;
  /** Owner-only — see ReportPost.lateBadgeHidden's own doc comment. Caller
   * (the "..." menu in report-card.tsx) is responsible for the permission
   * check; this just writes the flag. */
  setLateBadgeHidden: (postId: string, hidden: boolean) => void;
  toggleSave: (postId: string, userId: string) => void;
  toggleUnread: (postId: string, userId: string) => void;
  /** Clears `unreadFor` on every post in a room for this viewer — opening a
   * room's posts marks it read, same as any chat app. A no-op update (no
   * post in this topic was unread for them) never touches `posts` at all,
   * so this is safe to call every time a room is opened, not just once. */
  markTopicRead: (topicId: string, userId: string) => void;
  /** Same idea as `markTopicRead`, scoped to an explicit list of post ids instead of a whole room. */
  markPostsRead: (postIds: string[], userId: string) => void;
  toggleFavoriteTopic: (topicId: string, userId: string) => void;
  toggleHiddenTopic: (topicId: string, userId: string) => void;
  /** Creates a new named album for a room and returns its id. */
  addAlbum: (topicId: string, name: string, userId: string) => string;
  renameAlbum: (id: string, name: string) => void;
  /** Deleting an album never touches the images that pointed at it — they
   * just fall back to "not in any album" (see ReportPostImage.albumId) —
   * so nothing about the posts themselves needs to change here. */
  removeAlbum: (id: string) => void;
  /** เพิ่มรูปเข้าอัลบั้มตรง (ไม่ผ่านโพสต์) — url ซ้ำกับที่มีในอัลบั้มแล้วข้าม */
  addAlbumItems: (albumId: string, items: ReportAlbumItem[]) => void;
  removeAlbumItem: (albumId: string, itemId: string) => void;
  /** Keeps one link for the room and returns its id. Pinning the same URL
   * twice in a room updates the existing pin's title rather than stacking a
   * duplicate next to it. */
  pinLink: (topicId: string, url: string, title: string, userId: string) => string;
  renamePinnedLink: (id: string, title: string) => void;
  unpinLink: (id: string) => void;
  /** สร้าง/แก้กลุ่มผู้ส่ง (ใช้ซ้ำข้ามห้อง) */
  upsertSubmitterGroup: (group: SubmitterGroup) => void;
  removeSubmitterGroup: (id: string) => void;
}

// Server-synced via ServerStoreSync (apiKey "report-feed") in
// store-hydrator.tsx — shared across teammates, not per-browser.
/** ชื่อโพสต์ + หัวข้อ/บรรทัดทุกส่วน ผ่านตัวจัดสระ/วรรณยุกต์ซ้อน (modules/shared-text/tidy-thai.ts) */
function tidyPostFields<T extends { title?: string; sections?: { heading: string; bullets: string[] }[] }>(data: T): T {
  return {
    ...data,
    ...(typeof data.title === "string" ? { title: tidyThaiMarks(data.title) } : {}),
    ...(data.sections
      ? { sections: data.sections.map((s) => ({ ...s, heading: tidyThaiMarks(s.heading), bullets: s.bullets.map((b) => tidyThaiMarks(b)) })) }
      : {}),
  };
}

export const useReportFeedStore = create<ReportFeedStore>()(
  (set, get) => ({
      topics: defaultTopics,
      posts: [],
      albums: [],
      pinnedLinks: [],
      submitterGroups: [],
      loaded: false,
      addTopic: (data) => {
        const id = nextId("topic");
        set((s) => ({
          topics: [
            ...s.topics,
            {
              id,
              name: data.name,
              color: data.color ?? topicColors[s.topics.length % topicColors.length]!,
              icon: data.icon,
              logoUrl: data.logoUrl,
              parentId: data.parentId,
              description: data.description,
              visibility: data.visibility,
              feedViewMode: data.feedViewMode,
              isCategory: data.isCategory,
              createdAt: new Date().toISOString(),
              minImages: 0,
              cutoffs: [],
            },
          ],
        }));
        if (data.byUserId) {
          useActivityLogStore.getState().log({ userId: data.byUserId, action: "สร้างห้อง", target: data.name });
        }
        return id;
      },
      // Deleting a top-level (Teams-style) topic takes its sub-topics down
      // with it, same as deleting a Team removes its channels — a sub-topic
      // left pointing at a parentId that no longer exists would otherwise
      // dangle with no room settings/visibility of its own.
      removeTopic: (id, byUserId) => {
        const removedTopic = get().topics.find((t) => t.id === id);
        set((s) => {
          const removedIds = new Set([id, ...s.topics.filter((t) => t.parentId === id).map((t) => t.id)]);
          return {
            topics: s.topics.filter((t) => !removedIds.has(t.id)),
            posts: s.posts.filter((p) => !removedIds.has(p.topicId)),
          };
        });
        if (byUserId && removedTopic) {
          useActivityLogStore.getState().log({ userId: byUserId, action: "ลบห้อง", target: removedTopic.name });
        }
      },
      moveTopic: (id, patch, byUserId) => {
        set((s) => ({
          topics: s.topics.map((t) => (t.id === id ? { ...t, parentId: patch.parentId, order: patch.order } : t)),
        }));
        const topic = get().topics.find((t) => t.id === id);
        if (!topic) return;
        const destination = patch.parentId ? get().topics.find((t) => t.id === patch.parentId)?.name : undefined;
        useActivityLogStore.getState().log({
          userId: byUserId,
          action: "ย้ายห้อง",
          target: topic.name,
          detail: `ไป${destination ? ` ${destination}` : "หัวข้อหลัก"} ลำดับ ${patch.order}`,
        });
      },
      updateTopicSettings: (id, patch) => {
        const before = get().topics.find((t) => t.id === id);
        set((s) => ({
          topics: s.topics.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }));
        // Anyone whose submission rounds actually changed (added/dropped
        // from a round, or that round's own time/days/minImages moved under
        // them) gets told directly — "แจ้งคนที่โดนส่งในเวลานั้นด้วย" — instead
        // of silently finding out the next time they miss a deadline they
        // never knew existed. Centralized here (not in the dialogs that call
        // this) so it fires the same way whether saved from the plain
        // /settings page or room-settings-sheet.tsx's batched "บันทึก".
        if (before && patch.submissionRounds !== undefined) {
          const after = { ...before, ...patch };
          const notices = submissionRoundChangeNotices(
            after.name,
            before.submissionRounds ?? [],
            after.submissionRounds ?? [],
            after.visibility,
            get().submitterGroups
          );
          if (notices.length > 0) {
            const actorId = useIdentityStore.getState().viewingAsUserId;
            const link = `/chat-report/report-feed?topic=${id}`;
            for (const n of notices) {
              if (n.userId === actorId) continue; // ไม่ต้องแจ้งคนที่เพิ่งแก้เอง
              useNotificationStore.getState().notify({
                userId: n.userId,
                byUserId: actorId,
                message: n.message,
                link,
                topicName: after.name,
              });
            }
          }
        }
      },
      upsertSubmitterGroup: (group) =>
        set((s) => ({
          submitterGroups: s.submitterGroups.some((g) => g.id === group.id)
            ? s.submitterGroups.map((g) => (g.id === group.id ? group : g))
            : [...s.submitterGroups, group],
        })),
      removeSubmitterGroup: (id) =>
        set((s) => ({ submitterGroups: s.submitterGroups.filter((g) => g.id !== id) })),
      addPost: (topicId, authorId, rawData) => {
        // สระ/วรรณยุกต์ซ้อนผิดปกติ (ไม้โทนำหน้า 29 ตัว 24/11/2569) ตัดตั้งแต่ตอนบันทึก — ไม่ให้เข้าข้อมูลอีก
        const data = tidyPostFields(rawData);
        // Anyone @mentioned in the post gets a distinct "tagged you" notice —
        // same phrasing as the meeting-attendee tag elsewhere — instead of
        // being lumped into the generic broadcast below with everyone else.
        // Computed before the post is created so it can also seed the new
        // post's own `unreadFor` — an @mention should read as unread for the
        // mentioned person the same way a fresh post in their room does,
        // not require a separate manual "mark as unread" first (see
        // markPostsRead, cleared once they actually open ที่กล่าวถึงฉัน).
        const postText = data.sections.flatMap((s) => s.bullets).join("\n");
        const topicForTags = get().topics.find((t) => t.id === topicId);
        const mentionedUserIds = taggedUserIds(postText, topicForTags).filter((id) => id !== authorId);
        // "@ทุกคน" — scoped to whoever can actually see *this* room, not the
        // whole company (ดู textMentionsUser/canSeeReportTopic) — resolved
        // right below once `topic` is known.
        const hasEveryoneMention = extractMentionedIds(postText, "everyone").length > 0;
        // Captured up front (instead of generated inline inside the set()
        // call below) so a notification can deep-link straight to this exact
        // post — same ?topic=&post= shape ReportCard's own "copy link" uses.
        const postId = nextId("post");
        const link = `/chat-report/report-feed?topic=${topicId}&post=${postId}`;
        const topic = get().topics.find((t) => t.id === topicId);
        // Everyone who can see this room, minus the poster themselves — same
        // set the "new post" notification below reaches. `unreadFor` is what
        // the sidebar's dot/bold/count actually reads (see topic-sidebar.tsx's
        // topicUnreadPosts); seeding it with only @mentions left a plain post
        // with no mention invisible to the rest of the room forever — nobody
        // but the author and anyone explicitly tagged ever saw it as unread,
        // no matter how long they'd had the room closed.
        const otherMemberIds = topic
          ? users.filter((u) => u.id !== authorId && canSeeReportTopic(topic.visibility, u.id)).map((u) => u.id)
          : [];
        // "@ทุกคน" reaches the same set as otherMemberIds, minus anyone
        // already getting the explicit "แท็กคุณ" notice below (no double tag).
        const everyoneMentionRecipients = hasEveryoneMention
          ? otherMemberIds.filter((id) => !mentionedUserIds.includes(id))
          : [];
        set((s) => ({
          posts: [
            ...s.posts,
            {
              id: postId,
              topicId,
              authorId,
              createdAt: new Date().toISOString(),
              editedAt: null,
              pinned: false,
              savedBy: [],
              unreadFor: [...new Set([...mentionedUserIds, ...otherMemberIds])],
              reactions: {},
              stickerReactions: [],
              replies: [],
              ...data,
            },
          ],
        }));
        // เก็บไว้ในเครื่องจนกว่าจะถึงเซิร์ฟเวอร์ — หน้าโหลดใหม่ตัดกลาง (หลัง deploy) แล้วโพสต์หาย = ถูกหักว่าไม่ส่ง
        rememberUnsentPost(get().posts.find((p) => p.id === postId));
        const actorName = getUser(authorId)?.name ?? "มีคน";
        if (mentionedUserIds.length > 0) {
          useNotificationStore.getState().notifyMany(mentionedUserIds, authorId, `${actorName} แท็กคุณในโพสต์ "${data.title}"`, undefined, link, topic?.name);
        }
        if (everyoneMentionRecipients.length > 0) {
          useNotificationStore
            .getState()
            .notifyMany(everyoneMentionRecipients, authorId, `${actorName} แท็ก @ทุกคน ในโพสต์ "${data.title}"`, undefined, link, topic?.name);
        }
        // Teams-style "new post in a channel" notification — everyone who
        // can see this topic, minus the poster and anyone already tagged
        // above (one notification per post, not two). No per-topic
        // subscription toggle exists yet, so this is an all-or-nothing default.
        if (topic) {
          // เดิม: แจ้ง "โพสต์ใหม่ใน <ห้อง>" ให้ทุกคนที่เห็นห้อง ทำให้พนักงานเห็น
          // แจ้งเตือนโพสต์ของแผนกอื่นเต็มไปหมด ตอนนี้แจ้งเฉพาะเจ้าของระบบ
          // (CEO/owner — ทุกห้องทั้งบริษัท) และหัวหน้าแผนกของห้องนั้นๆ (เฉพาะ
          // ห้อง/แผนกที่ตัวเองดูแล) เพื่อใช้เป็น "ภาพรวมทั้งหมด" ที่สลับดูได้
          // ในกระดิ่ง/หน้าแจ้งเตือน ("หัวหน้าจะเลือกได้ระหว่างแจ้งเตือนของตัวเอง
          // ที่มี action หรือทั้งหมดของบริษัท...เฉพาะแผนกที่ตัวเองดูแล") ส่วนคน
          // ทั่วไปจะได้รับแค่แจ้งเตือนที่เกี่ยวกับตัวเอง (ถูกแท็ก/มีคนตอบโพสต์
          // เรา/รีแอ็กชัน/งาน/ตั๋วปัญหา) เท่านั้น การนับ unread ของกระดิ่งก็ไม่รวม
          // kind "room_post" (ดู useReportTaskUnreadCount)
          const headIds = new Set<string>();
          for (const d of departments) {
            if (topic.visibility?.departmentIds?.includes(d.id)) headIds.add(d.headId);
          }
          const overviewRecipients = users
            .filter(
              (u) =>
                (isOwner(u.id) || headIds.has(u.id)) &&
                u.id !== authorId &&
                !mentionedUserIds.includes(u.id) &&
                !everyoneMentionRecipients.includes(u.id)
            )
            .map((u) => u.id);
          if (overviewRecipients.length > 0) {
            useNotificationStore
              .getState()
              .notifyMany(overviewRecipients, authorId, `${actorName} โพสต์ใหม่ใน "${topic.name}": ${data.title}`, undefined, link, topic.name, "room_post");
          }
        }
      },
      editPost: (postId, rawData) => {
        const data = tidyPostFields(rawData);
        const before = get().posts.find((p) => p.id === postId);
        // คนที่เพิ่ง @แท็กเพิ่มตอนแก้ไข (ไม่มีในฉบับก่อน) ต้องได้แจ้งเตือนเหมือนตอนโพสต์ครั้งแรก
        // ("กดแก้ไขแล้ว @ชื่อ มันไม่เด้งแจ้งเตือน") — คนที่ถูกแท็กอยู่แล้วไม่แจ้งซ้ำ
        const textOf = (sections: { bullets: string[] }[] | undefined) => (sections ?? []).flatMap((x) => x.bullets).join("\n");
        const oldText = textOf(before?.sections);
        const newText = textOf(data.sections ?? before?.sections);
        const authorId = before?.authorId ?? "";
        const tagTopic = before ? get().topics.find((t) => t.id === before.topicId) : undefined;
        const oldUsers = new Set(taggedUserIds(oldText, tagTopic));
        const addedUsers = taggedUserIds(newText, tagTopic).filter((id) => id !== authorId && !oldUsers.has(id));
        const addedEveryone = extractMentionedIds(newText, "everyone").length > 0 && extractMentionedIds(oldText, "everyone").length === 0;
        const topic = before ? get().topics.find((t) => t.id === before.topicId) : undefined;
        const everyoneRecipients =
          addedEveryone && topic
            ? users
                .filter((u) => u.id !== authorId && !addedUsers.includes(u.id) && canSeeReportTopic(topic.visibility, u.id))
                .map((u) => u.id)
            : [];

        set((s) => ({
          posts: s.posts.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  ...data,
                  editedAt: new Date().toISOString(),
                  // ให้ขึ้น "ยังไม่อ่าน" กับคนที่เพิ่งถูกแท็ก เหมือนโพสต์ใหม่
                  unreadFor: [...new Set([...(p.unreadFor ?? []), ...addedUsers, ...everyoneRecipients])],
                }
              : p
          ),
        }));

        if (!before) return;
        const link = `/chat-report/report-feed?topic=${before.topicId}&post=${postId}`;
        const title = data.title ?? before.title;
        const actorName = getUser(authorId)?.name ?? "มีคน";
        if (addedUsers.length > 0) {
          useNotificationStore.getState().notifyMany(addedUsers, authorId, `${actorName} แท็กคุณในโพสต์ "${title}"`, undefined, link, topic?.name);
        }
        if (everyoneRecipients.length > 0) {
          useNotificationStore
            .getState()
            .notifyMany(everyoneRecipients, authorId, `${actorName} แท็ก @ทุกคน ในโพสต์ "${title}"`, undefined, link, topic?.name);
        }
      },
      removePost: (id) => {
        forgetUnsentPost(id); // ลบเอง = ไม่ต้องกู้กลับตอนโหลดหน้าใหม่
        set((s) => ({ posts: s.posts.filter((p) => p.id !== id) }));
      },
      setPostLinkedTask: (postId, taskId) =>
        set((s) => ({ posts: s.posts.map((p) => (p.id === postId ? { ...p, linkedTaskId: taskId } : p)) })),
      setReplyLinkedTask: (postId, replyId, taskId) =>
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id === postId ? { ...p, replies: p.replies.map((r) => (r.id === replyId ? { ...r, linkedTaskId: taskId } : r)) } : p
          ),
        })),
      setImageAlbum: (postId, imageId, albumId) =>
        set((s) => ({
          posts: s.posts.map((p) => {
            if (p.id !== postId) return p;
            const setOn = (img: ReportPostImage) => (img.id === imageId ? { ...img, albumId } : img);
            return {
              ...p,
              images: p.images.map(setOn),
              replies: p.replies.map((r) => (r.images ? { ...r, images: r.images.map(setOn) } : r)),
            };
          }),
        })),
      toggleReaction: (postId, emoji, userId) => {
        let added = false;
        set((s) => ({
          posts: s.posts.map((p) => {
            if (p.id !== postId) return p;
            const current = p.reactions[emoji] ?? [];
            added = !current.includes(userId);
            const next = added ? [...current, userId] : current.filter((id) => id !== userId);
            return { ...p, reactions: { ...p.reactions, [emoji]: next } };
          }),
        }));
        // Reactions double as a quick "seen/acknowledged this" for the
        // person checking reports — worth notifying the post owner about,
        // same as a reply, but only on adding one (removing a reaction
        // isn't news) and never for reacting to your own post.
        if (!added) return;
        const post = get().posts.find((p) => p.id === postId);
        if (!post || post.authorId === userId) return;
        const actorName = getUser(userId)?.name ?? "มีคน";
        useNotificationStore.getState().notify({
          userId: post.authorId,
          byUserId: userId,
          message: `${actorName} ทำเครื่องหมาย ${emoji} ให้โพสต์ของคุณ "${post.title}"`,
          link: `/chat-report/report-feed?topic=${post.topicId}&post=${postId}`,
          topicName: get().topics.find((t) => t.id === post.topicId)?.name,
        });
      },
      addStickerReaction: (postId, stickerId, byUserId, targetUserId) => {
        const sticker = useStickerStore.getState().stickers.find((s) => s.id === stickerId);
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id !== postId
              ? p
              : {
                  ...p,
                  stickerReactions: [
                    ...p.stickerReactions,
                    {
                      id: `${postId}-stk-${uuid()}`,
                      stickerId,
                      byUserId,
                      createdAt: new Date().toISOString(),
                      ...(targetUserId ? { targetUserId } : {}),
                    },
                  ],
                }
          ),
        }));
        const post = get().posts.find((p) => p.id === postId);
        if (!post || !sticker) return;
        // ระบุ "ให้ใคร" ในบันทึกกิจกรรมด้วย ไม่ใช่แค่ชื่อสติกเกอร์ + โพสต์
        // ("มีให้บอกด้วยสิ...ใส่อิโมจิแบบมีผลต่อคะแนนให้ใคร") — เจ้าของโพสต์
        // คือคนที่โดนหัก/ได้คะแนน ไม่ใช่คนกด — หรือคนที่หัวหน้าเลือก (คนที่ถูกแท็ก/ตอบในโพสต์)
        useActivityLogStore.getState().log({
          userId: byUserId,
          action: "ติดสติกเกอร์",
          target: post.title,
          detail: `${sticker.label} ให้ ${getUser(targetUserId ?? post.authorId)?.name ?? "ไม่ทราบชื่อ"}`,
        });
        // แจ้งคนที่โดนหัก/ได้คะแนน — เดิมสติกเกอร์บนโพสต์ไม่แจ้งใครเลย (งานแจ้งอยู่แล้ว ดู task-store addReaction)
        const recipient = targetUserId ?? post.authorId;
        if (recipient !== byUserId) {
          const actorName = getUser(byUserId)?.name ?? "มีคน";
          const pts = sticker.points;
          useNotificationStore.getState().notify({
            userId: recipient,
            byUserId,
            message: `${actorName} ติดสติกเกอร์ "${sticker.emoji} ${sticker.label}" ให้คุณ ในโพสต์ "${post.title}"${
              pts !== 0 ? ` (${pts > 0 ? `+${pts}` : pts} คะแนน)` : ""
            }`,
            link: `/chat-report/report-feed?topic=${post.topicId}&post=${postId}`,
            topicName: get().topics.find((t) => t.id === post.topicId)?.name,
          });
        }
      },
      removeStickerReaction: (postId, reactionId, byUserId) => {
        const post = get().posts.find((p) => p.id === postId);
        const removed = post?.stickerReactions.find((r) => r.id === reactionId);
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id !== postId ? p : { ...p, stickerReactions: p.stickerReactions.filter((r) => r.id !== reactionId) }
          ),
        }));
        if (!post) return;
        const sticker = removed ? useStickerStore.getState().stickers.find((s) => s.id === removed.stickerId) : undefined;
        useActivityLogStore.getState().log({
          userId: byUserId,
          action: "ลบสติกเกอร์",
          target: post.title,
          detail: sticker
            ? `${sticker.label} ที่เคยให้ ${getUser(removed?.targetUserId ?? post.authorId)?.name ?? "ไม่ทราบชื่อ"}`
            : undefined,
        });
      },
      addTaskCardReply: (postId, authorId, task, replyToId) => {
        const post = get().posts.find((p) => p.id === postId);
        if (!post || post.replies.some((r) => r.taskCard?.taskId === task.id)) return;
        const topic = get().topics.find((t) => t.id === post.topicId);
        const others = topic ? users.filter((u) => u.id !== authorId && canSeeReportTopic(topic.visibility, u.id)).map((u) => u.id) : [];
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  replies: [
                    ...p.replies,
                    {
                      id: nextId("reply"),
                      authorId,
                      body: "",
                      createdAt: new Date().toISOString(),
                      replyToId,
                      unreadFor: others,
                      taskCard: { taskId: task.id, title: task.title.slice(0, 200) },
                    },
                  ],
                }
              : p
          ),
        }));
      },
      addReply: (postId, authorId, rawBody, extra) => {
        const body = tidyThaiMarks(rawBody);
        // Captured up front so notifications below can deep-link straight to
        // this exact reply (?topic=&post=&reply=), same shape ReportCard's
        // own "copy link on a comment" already produces.
        const replyId = nextId("reply");
        const repliedPost = get().posts.find((p) => p.id === postId);
        const repliedTopic = repliedPost ? get().topics.find((t) => t.id === repliedPost.topicId) : undefined;
        // Same set addPost seeds a fresh post's unreadFor with — everyone who
        // can see this room, minus whoever's replying. Drives both the
        // in-thread "ข้อความใหม่" divider (this reply's own unreadFor) and
        // the post's own unread signal in the sidebar (a plain reply used to
        // flag neither — only an @mention inside one did, see the comment
        // that used to sit where mentionedInReply's block is below).
        const otherReplyMemberIds = repliedTopic
          ? users.filter((u) => u.id !== authorId && canSeeReportTopic(repliedTopic.visibility, u.id)).map((u) => u.id)
          : [];
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  unreadFor: [...new Set([...p.unreadFor, ...otherReplyMemberIds])],
                  replies: [
                    ...p.replies,
                    {
                      id: replyId,
                      authorId,
                      body,
                      createdAt: new Date().toISOString(),
                      images: extra?.images,
                      highlightColor: extra?.highlightColor,
                      replyToId: extra?.replyToId,
                      unreadFor: otherReplyMemberIds,
                    },
                  ],
                }
              : p
          ),
        }));
        // Notify whoever's specifically being answered — the quoted reply's
        // author if this is a reply-to-a-comment, otherwise the post author
        // — never both if they're the same person, and never yourself.
        const post = get().posts.find((p) => p.id === postId);
        if (!post) return;
        const actorName = getUser(authorId)?.name ?? "มีคน";
        // ตอบด้วยสติกเกอร์/รูปอย่างเดียว ไม่มีข้อความ — บอกว่าส่งอะไรมา แทนแจ้งเตือนเปล่า ๆ
        const preview = body.trim()
          ? mentionMarkersToPlainText(body.split("\n")[0] ?? "").slice(0, 60)
          : extra?.images?.some((img) => img.sticker)
            ? "ส่งสติกเกอร์"
            : "ส่งรูป";
        const link = `/chat-report/report-feed?topic=${post.topicId}&post=${postId}&reply=${replyId}`;
        const quotedAuthorId = extra?.replyToId ? post.replies.find((r) => r.id === extra.replyToId)?.authorId : undefined;
        if (quotedAuthorId && quotedAuthorId !== authorId) {
          useNotificationStore.getState().notify({
            userId: quotedAuthorId,
            byUserId: authorId,
            message: `${actorName} ตอบกลับความคิดเห็นของคุณใน "${post.title}"${preview ? `: ${preview}` : ""}`,
            link,
            topicName: repliedTopic?.name,
          });
        }
        if (post.authorId !== authorId && post.authorId !== quotedAuthorId) {
          useNotificationStore.getState().notify({
            userId: post.authorId,
            byUserId: authorId,
            message: `${actorName} ตอบกลับโพสต์ของคุณ "${post.title}"${preview ? `: ${preview}` : ""}`,
            link,
            topicName: repliedTopic?.name,
          });
        }
        // Anyone @mentioned in the reply, same "tagged you" phrasing as a
        // new post — skip whoever already got notified above as the
        // quoted-reply author or the post author, so a comment doesn't
        // double-notify someone who's both @mentioned and being replied to.
        const mentionedInReply = taggedUserIds(body, repliedTopic).filter(
          (id) => id !== authorId && id !== quotedAuthorId && id !== post.authorId
        );
        // "@ทุกคน" in a reply — same room-scoped resolution as addPost above,
        // minus whoever already got a more specific notice (quoted author,
        // post author, or an explicit individual @mention) in this same reply.
        const hasEveryoneMentionInReply = extractMentionedIds(body, "everyone").length > 0;
        const everyoneMentionReplyRecipients = hasEveryoneMentionInReply
          ? otherReplyMemberIds.filter(
              (id) => id !== quotedAuthorId && id !== post.authorId && !mentionedInReply.includes(id)
            )
          : [];
        if (mentionedInReply.length > 0) {
          // Already unread for them via otherReplyMemberIds above (anyone
          // @mentioned can see the room by definition) — just the "tagged
          // you" notification is specific to a mention.
          useNotificationStore.getState().notifyMany(mentionedInReply, authorId, `${actorName} แท็กคุณในความคิดเห็นของโพสต์ "${post.title}"`, undefined, link, repliedTopic?.name);
        }
        // คนที่เคยแสดงความคิดเห็นในโพสต์นี้ — ให้รู้ว่ามีคนตอบต่อในกระทู้ แม้ไม่ได้ถูกแท็ก
        // (เดิมแจ้งแค่เจ้าของโพสต์/คนที่ถูกตอบตรง ๆ คนอื่นในกระทู้เก่าไม่รู้เลย ต้องไล่หาจากเวลาเอง)
        // ข้ามคนที่ได้แจ้งเตือนแบบเจาะจงกว่าในข้อความนี้แล้ว และคนที่มองห้องนี้ไม่เห็นแล้ว
        const alreadyNotified = new Set<string>([
          authorId,
          post.authorId,
          ...(quotedAuthorId ? [quotedAuthorId] : []),
          ...mentionedInReply,
          ...everyoneMentionReplyRecipients,
        ]);
        const canStillSee = new Set(otherReplyMemberIds);
        // + คนที่ถูกแท็กในโพสต์ หรือในคอมเมนต์ก่อนหน้า (ติดตามโพสต์แบบเฟซบุ๊ก — ผู้ใช้ 26/11/2569) ไม่นับ @ทุกคน
        // (taggedUserIds ไม่รวม @ทุกคน — โพสต์ประกาศ @ทุกคน จะไม่ทำให้ทุกคอมเมนต์แจ้งทั้งห้อง)
        const earlierReplies = post.replies.filter((r) => r.id !== replyId);
        const taggedEarlier = [
          ...taggedUserIds(post.sections.flatMap((s) => s.bullets).join("\n"), repliedTopic),
          ...earlierReplies.flatMap((r) => taggedUserIds(r.body ?? "", repliedTopic)),
        ];
        const threadParticipants = [
          ...new Set([...earlierReplies.map((r) => r.authorId), ...taggedEarlier]),
        ].filter((id) => !alreadyNotified.has(id) && canStillSee.has(id));
        // เคยคอมเมนต์ = ข้อความเดิม · ถูกแท็กอย่างเดียว (ยังไม่เคยคอมเมนต์) = "ในโพสต์ที่คุณถูกแท็ก"
        const commented = new Set(earlierReplies.map((r) => r.authorId));
        const threadCommenters = threadParticipants.filter((id) => commented.has(id));
        const threadTaggedOnly = threadParticipants.filter((id) => !commented.has(id));
        if (threadCommenters.length > 0) {
          useNotificationStore
            .getState()
            .notifyMany(
              threadCommenters,
              authorId,
              `${actorName} ตอบกลับในโพสต์ที่คุณแสดงความคิดเห็น "${post.title}"${preview ? `: ${preview}` : ""}`,
              undefined,
              link,
              repliedTopic?.name
            );
        }
        if (threadTaggedOnly.length > 0) {
          useNotificationStore
            .getState()
            .notifyMany(
              threadTaggedOnly,
              authorId,
              `${actorName} ตอบกลับในโพสต์ที่คุณถูกแท็ก "${post.title}"${preview ? `: ${preview}` : ""}`,
              undefined,
              link,
              repliedTopic?.name
            );
        }
        if (everyoneMentionReplyRecipients.length > 0) {
          useNotificationStore
            .getState()
            .notifyMany(everyoneMentionReplyRecipients, authorId, `${actorName} แท็ก @ทุกคน ในความคิดเห็นของโพสต์ "${post.title}"`, undefined, link, repliedTopic?.name);
        }
      },
      editReply: (postId, replyId, rawData) => {
        const data = { ...rawData, body: tidyThaiMarks(rawData.body) };
        const post = get().posts.find((p) => p.id === postId);
        const reply = post?.replies.find((r) => r.id === replyId);
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id !== postId
              ? p
              : {
                  ...p,
                  replies: p.replies.map((r) =>
                    r.id === replyId ? { ...r, body: data.body, images: data.images, editedAt: new Date().toISOString() } : r
                  ),
                }
          ),
        }));
        // แก้ความคิดเห็นแล้ว @แท็กคนเพิ่ม — แจ้งเฉพาะคนที่เพิ่งถูกแท็ก (เหมือนตอนตอบครั้งแรก)
        if (!post || !reply) return;
        // คนที่เพิ่งถูกแท็ก (ตัวบุคคล · แผนก · @CEO) — แก้แล้วแท็กเพิ่มได้จากช่องแก้ที่มีเมนู @ แล้ว
        const editTopic = get().topics.find((t) => t.id === post.topicId);
        const oldIds = new Set(taggedUserIds(reply.body ?? "", editTopic));
        const added = taggedUserIds(data.body, editTopic).filter((id) => id !== reply.authorId && !oldIds.has(id));
        if (added.length === 0) return;
        const actorName = getUser(reply.authorId)?.name ?? "มีคน";
        useNotificationStore
          .getState()
          .notifyMany(
            added,
            reply.authorId,
            `${actorName} แท็กคุณในความคิดเห็นของโพสต์ "${post.title}"`,
            undefined,
            `/chat-report/report-feed?topic=${post.topicId}&post=${postId}`,
            get().topics.find((t) => t.id === post.topicId)?.name
          );
      },
      deleteReply: (postId, replyId) =>
        set((s) => ({
          posts: s.posts.map((p) =>
            p.id !== postId ? p : { ...p, replies: p.replies.filter((r) => r.id !== replyId) }
          ),
        })),
      toggleReplyReaction: (postId, replyId, emoji, userId) => {
        let added = false;
        set((s) => ({
          posts: s.posts.map((p) => {
            if (p.id !== postId) return p;
            return {
              ...p,
              replies: p.replies.map((r) => {
                if (r.id !== replyId) return r;
                const current = r.reactions?.[emoji] ?? [];
                added = !current.includes(userId);
                const next = added ? [...current, userId] : current.filter((id) => id !== userId);
                return { ...r, reactions: { ...r.reactions, [emoji]: next } };
              }),
            };
          }),
        }));
        // Same "notify on add only, never for reacting to your own" rule as
        // toggleReaction on the post itself.
        if (!added) return;
        const post = get().posts.find((p) => p.id === postId);
        const reply = post?.replies.find((r) => r.id === replyId);
        if (!post || !reply || reply.authorId === userId) return;
        const actorName = getUser(userId)?.name ?? "มีคน";
        useNotificationStore.getState().notify({
          userId: reply.authorId,
          byUserId: userId,
          message: `${actorName} ทำเครื่องหมาย ${emoji} ให้ความคิดเห็นของคุณใน "${post.title}"`,
          link: `/chat-report/report-feed?topic=${post.topicId}&post=${postId}&reply=${replyId}`,
          topicName: get().topics.find((t) => t.id === post.topicId)?.name,
        });
      },
      togglePin: (postId) =>
        set((s) => ({
          posts: s.posts.map((p) => (p.id === postId ? { ...p, pinned: !p.pinned } : p)),
        })),
      setLateBadgeHidden: (postId, hidden) =>
        set((s) => ({
          posts: s.posts.map((p) => (p.id === postId ? { ...p, lateBadgeHidden: hidden } : p)),
        })),
      toggleSave: (postId, userId) =>
        set((s) => ({
          posts: s.posts.map((p) => {
            if (p.id !== postId) return p;
            const saved = p.savedBy.includes(userId) ? p.savedBy.filter((id) => id !== userId) : [...p.savedBy, userId];
            return { ...p, savedBy: saved };
          }),
        })),
      toggleUnread: (postId, userId) =>
        set((s) => ({
          posts: s.posts.map((p) => {
            if (p.id !== postId) return p;
            const unread = p.unreadFor.includes(userId) ? p.unreadFor.filter((id) => id !== userId) : [...p.unreadFor, userId];
            return { ...p, unreadFor: unread };
          }),
        })),
      markTopicRead: (topicId, userId) =>
        set((s) => {
          const anyUnread = s.posts.some(
            (p) => p.topicId === topicId && (p.unreadFor.includes(userId) || p.replies.some((r) => r.unreadFor?.includes(userId)))
          );
          if (!anyUnread) return s;
          return {
            posts: s.posts.map((p) =>
              p.topicId === topicId
                ? { ...p, unreadFor: p.unreadFor.filter((id) => id !== userId), replies: clearReplyUnread(p.replies, userId) }
                : p
            ),
          };
        }),
      /** Clears `unreadFor` on a specific set of posts (and their replies)
       * for this viewer — used by ที่กล่าวถึงฉัน (topic-sidebar.tsx's
       * MENTIONS_ID), which spans posts across many rooms so
       * `markTopicRead`'s whole-room sweep isn't the right granularity there. */
      markPostsRead: (postIds, userId) =>
        set((s) => {
          const ids = new Set(postIds);
          const anyUnread = s.posts.some(
            (p) => ids.has(p.id) && (p.unreadFor.includes(userId) || p.replies.some((r) => r.unreadFor?.includes(userId)))
          );
          if (!anyUnread) return s;
          return {
            posts: s.posts.map((p) =>
              ids.has(p.id)
                ? { ...p, unreadFor: p.unreadFor.filter((id) => id !== userId), replies: clearReplyUnread(p.replies, userId) }
                : p
            ),
          };
        }),
      toggleFavoriteTopic: (topicId, userId) =>
        set((s) => ({
          topics: s.topics.map((t) => {
            if (t.id !== topicId) return t;
            const favoritedBy = t.favoritedBy ?? [];
            const next = favoritedBy.includes(userId) ? favoritedBy.filter((id) => id !== userId) : [...favoritedBy, userId];
            return { ...t, favoritedBy: next };
          }),
        })),
      toggleHiddenTopic: (topicId, userId) =>
        set((s) => ({
          topics: s.topics.map((t) => {
            if (t.id !== topicId) return t;
            const hiddenBy = t.hiddenBy ?? [];
            const next = hiddenBy.includes(userId) ? hiddenBy.filter((id) => id !== userId) : [...hiddenBy, userId];
            return { ...t, hiddenBy: next };
          }),
        })),
      setNotifyPreference: (topicId, userId, pref) =>
        set((s) => ({
          topics: s.topics.map((t) =>
            t.id === topicId ? { ...t, notifyPreference: { ...t.notifyPreference, [userId]: pref } } : t
          ),
        })),
      addAlbum: (topicId, name, userId) => {
        const id = nextId("album");
        set((s) => ({
          albums: [...s.albums, { id, topicId, name, createdAt: new Date().toISOString(), createdBy: userId }],
        }));
        return id;
      },
      renameAlbum: (id, name) =>
        set((s) => ({
          albums: s.albums.map((a) => (a.id === id ? { ...a, name } : a)),
        })),
      removeAlbum: (id) =>
        set((s) => ({
          albums: s.albums.filter((a) => a.id !== id),
        })),
      addAlbumItems: (albumId, items) =>
        set((s) => ({
          albums: s.albums.map((a) => {
            if (a.id !== albumId) return a;
            const have = new Set((a.items ?? []).map((i) => i.url ?? i.dataUrl));
            const fresh = items.filter((i) => !have.has(i.url ?? i.dataUrl));
            return fresh.length ? { ...a, items: [...(a.items ?? []), ...fresh] } : a;
          }),
        })),
      removeAlbumItem: (albumId, itemId) =>
        set((s) => ({
          albums: s.albums.map((a) => (a.id === albumId ? { ...a, items: (a.items ?? []).filter((i) => i.id !== itemId) } : a)),
        })),
      pinLink: (topicId, url, title, userId) => {
        // The same URL posted twice in a room is one link worth keeping, not
        // two — re-pinning it is how you rename a pin you already made, which
        // is also what the "ปักหมุด" button on an already-pinned post link
        // ends up doing.
        const existing = get().pinnedLinks.find((l) => l.topicId === topicId && l.url === url);
        if (existing) {
          set((s) => ({ pinnedLinks: s.pinnedLinks.map((l) => (l.id === existing.id ? { ...l, title } : l)) }));
          return existing.id;
        }
        const id = nextId("pinlink");
        set((s) => ({
          pinnedLinks: [...s.pinnedLinks, { id, topicId, url, title, createdAt: new Date().toISOString(), createdBy: userId }],
        }));
        return id;
      },
      renamePinnedLink: (id, title) =>
        set((s) => ({
          pinnedLinks: s.pinnedLinks.map((l) => (l.id === id ? { ...l, title } : l)),
        })),
      unpinLink: (id) =>
        set((s) => ({
          pinnedLinks: s.pinnedLinks.filter((l) => l.id !== id),
        })),
  })
);

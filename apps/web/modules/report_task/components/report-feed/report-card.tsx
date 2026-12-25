"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { taggedUserIds, textMentionsUser } from "@/modules/report_task/lib/report-feed-mentions";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { Button } from "@/modules/report_task/components/ui/button";
import { Checkbox } from "@/modules/report_task/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/modules/report_task/components/ui/alert-dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/modules/report_task/components/ui/dialog";
import { AiGradeNote } from "@/modules/report_task/components/report-feed/ai-grade-note";
import { useReportTaskOpener } from "@/modules/report_task/components/report-feed/use-report-task-opener";
import { useReportWorkOrderOpener } from "@/modules/report_task/components/report-feed/use-report-work-order-opener";
import { getUser, users as directoryUsers, departments, isOwner } from "@/modules/report_task/lib/directory";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { useDepartmentStore } from "@/modules/report_task/store/department-store";
import { useStickerStore } from "@/modules/report_task/store/sticker-store";
import { useStickerUsageStore, sortByUsage } from "@/modules/report_task/store/sticker-usage-store";
import { notifyStickerChange } from "@/modules/report_task/lib/notify-sticker-change";
import { StickerManagerPanel } from "@/modules/report_task/components/shared/sticker-manager-dialog";
import { StickerConfirmDialog, StickerUndoDialog, type StickerUndo } from "@/modules/report_task/components/shared/sticker-confirm-dialog";
import { showStickerToast } from "@/modules/report_task/lib/sticker-toast";
import type { Sticker } from "@/modules/report_task/types";
import { canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import {
  useReportFeedStore,
  topicColors,
  type ReportPost,
  type ReportPostImage,
  type ReportPostReply,
  type ReportTopic,
} from "@/modules/report_task/store/report-feed-store";
import { cutoffsOnDay, lateCutoffFor, minImagesNow, onTimeCutoffFor } from "@/modules/report_task/lib/report-cutoff";
import { roundInOutage } from "@/modules/report_task/lib/report-outage";
import {
  roundIgnoresDateExemptions,
  roundsForUserOnDay,
  attributePostToRound,
  effectiveRoundsOf,
  roundFrequencyOf,
  earlyDueDayOf,
} from "@/modules/report_task/lib/submission-rounds";
import { useReportPenaltySettingsStore } from "@/modules/report_task/store/report-penalty-settings-store";
import { isExemptDate, isOtOnDayOff } from "@/modules/report_task/lib/report-feed-exemptions";
import { useReportComplianceExemptions } from "@/modules/report_task/hooks/use-report-compliance-exemptions";
import { localDateStr } from "@/modules/report_task/lib/now";
import {
  bulletsTextToHtml,
  bulletsFromText,
  CHECKLIST_CHECKED,
  CHECKLIST_UNCHECKED,
  htmlEditorToBulletsText,
  mentionMarkersToPlainText,
  renderRichBulletText,
  renderSectionBullets,
  EVERYONE_MENTION_ID,
  CEO_MENTION_ID,
  type MentionType,
  mentionMenuHorizontal,
} from "@/modules/report_task/lib/report-feed-rich-text";
import { uploadReportMedia } from "@/modules/report_task/lib/image-resize";
import { dropZoneProps, hasClipboardText } from "@/lib/annotate/annotate";
import { useAttachmentSettingsStore } from "@/modules/report_task/store/attachment-settings-store";
import { ReportMediaThumb } from "@/modules/report_task/components/report-feed/report-media-thumb";
import { ReportFileChip } from "@/modules/report_task/components/report-feed/report-file-chip";
import { docThumbSrc } from "@/lib/doc-thumb";
import { DocNameBar } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import { REPORT_ATTACHMENT_ACCEPT, attachmentKind } from "@/modules/report_task/lib/report-attachment-kind";
import { photoCount } from "@/modules/report_task/lib/report-attachment-kind";
import { NewMessagesDivider } from "@/modules/report_task/components/report-feed/report-new-divider";
import { ReportPostFields, newSection, type DraftSection } from "@/modules/report_task/components/report-feed/report-post-fields";
import { checkReportFormat, formatProblem, formatTemplate } from "@/modules/report_task/lib/report-format";
import { useReportTagStore } from "@/modules/report_task/store/report-tag-store";
import { ReportTagChip } from "@/modules/report_task/components/report-feed/report-tag-chip";
import { ReportImageLightbox } from "@/modules/report_task/components/report-feed/report-image-lightbox";
import { ReportReply } from "@/modules/report_task/components/report-feed/report-reply";
import { detectMentionTrigger, insertMentionChip, type MentionItem } from "@/modules/report_task/components/report-feed/mention-utils";
import { TextColorButtons, applyTextColor } from "@/modules/report_task/components/report-feed/text-color-buttons";
import { LinkInsertPopover } from "@/modules/report_task/components/report-feed/link-insert-popover";
import { cn } from "@/modules/report_task/lib/utils";
import { REACTION_CHIP_CLASS, ReactionPicker } from "@/components/emoji-picker";
import { EmojiStickerPicker, StickerImage } from "@/components/sticker-panel";
import type { Sticker as CompanySticker } from "@/lib/stickers-client";
import { activeReactionList } from "@/lib/emoji";
import { toast } from "sonner";
import { useFeedThumbs } from "@/modules/report_task/components/report-feed/feed-thumbs";
import { feedImageSrc, firstScreenRatio } from "@/modules/report_task/lib/feed-image";
import { clampSections, LONG_POST_BULLET_THRESHOLD } from "@/modules/report_task/lib/clamp-sections";
import { formatDateTimeFull, formatDateTimeShort } from "@/modules/report_task/lib/format";
import {
  Bold,
  Camera,
  Bookmark,
  BookmarkCheck,
  Building2,
  Crown,
  Check,
  ClipboardList,
  Wrench,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  Italic,
  Link2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Quote,
  Reply as ReplyIcon,
  Send,
  Share2,
  Shield,
  ShieldOff,
  Smile,
  SmilePlus,
  Trash2,
  TriangleAlert,
  Underline,
  Strikethrough,
  User,
  Users,
  X,
} from "lucide-react";
import { uuid } from "@/modules/report_task/lib/uuid";
import { isCoarsePointer } from "@/modules/report_task/lib/device";

import { useCeoTitle } from "@/lib/ceo-title-client";
import { useReportFeedTx } from "@/lib/area-tx/report-feed";
import { useMoreUiTx } from "@/lib/area-tx/more-ui";
import { errorText } from "@/lib/error-text";
// ขยายจาก 12 เป็นชุดใหญ่ขึ้นอีก ("สติกเกอร์ปกติด้วยสิแบบมีให้เลือกเยอะๆ") —
// เลี่ยงอิโมจิที่ชนกับชุดสติกเกอร์มีคะแนนเริ่มต้น (😡⚠️🔥👏⭐ ดู
// data/stickers.ts) เพราะอันเดียวกันไปโผล่สองแถวในป็อปอัปเดียวกันจะงงว่า
// ทำไมกดแล้วมีผลไม่เท่ากัน. แถวนี้ยาวเกินหนึ่งแถวแล้ว — popover เลย
// ครอบด้วย max-height + scroll (ดูจุดที่ใช้ reactionEmojis ด้านล่าง) แทนที่
// จะปล่อยให้ป็อปอัปสูงเกินจอ.
const reactionEmojis = [
  "👍", "👎", "❤️", "🧡", "💛", "💚", "💙", "💜",
  "🎉", "🥳", "😂", "🤣", "😮", "😢", "😭", "🙏",
  "🙌", "💯", "👀", "🤔", "✅", "❌", "💡", "😍",
  "🥰", "😎", "😅", "😴", "🤯", "👌", "💪", "🤝",
  "🫡", "😱", "🤗", "😆", "🙄", "😏",
];
/** คอลัมน์ของตารางอิโมจิในช่องตอบกลับ — 8 × 40px พอดีมือถือจอเล็ก */
/** แถวหัวโพสต์ต้องกว้างเท่านี้ (px) ถึงใส่ ชื่อ · แผนก · เวลา · ป้ายรอบ ได้ในแถวเดียว — มือถือได้ ~260-300 */
const HEADER_BADGE_MIN_WIDTH = 340;
const MAX_VISIBLE_IMAGES = 5;


/**
 * ชื่อรอบมักถูกตั้งซ้ำกับชื่อห้องไว้ข้างหน้า ("Daily-report-Morning" ในห้อง
 * "daily-report") พอเอามาขึ้นป้ายทุกโพสต์ ส่วนที่ซ้ำกินที่ไปเปล่า ๆ จนแถวหัว
 * โพสต์ตกบรรทัด ("มันกินพื้นที่มากเลยอะ เปลืองอะ") — ตัดส่วนที่ซ้ำกับชื่อห้อง
 * ออก เหลือเฉพาะส่วนที่บอกว่าเป็นรอบไหนจริง ๆ
 *
 * ถ้าตัดแล้วไม่เหลืออะไร (ห้อง "Weekly-report" ที่รอบชื่อเดียวกันเป๊ะ) คืนชื่อ
 * เต็มไปเหมือนเดิม ดีกว่าโชว์ป้ายเปล่า
 */
function shortRoundLabel(label: string, topicName: string): string {
  const full = label.trim();
  const room = topicName.trim();
  if (!room || !full.toLowerCase().startsWith(room.toLowerCase())) return full;
  const rest = full.slice(room.length).replace(/^[\s\-–—_:·.]+/, "").trim();
  return rest || full;
}

// ปุ่มจัดรูปแบบในช่องตอบกลับ (ตัวหนา/เอียง/ขีดเส้นใต้/ลิงก์/อิโมจิ) — ซ่อนบนจอสัมผัส: บนมือถือมันกินที่
// ของข้อความที่กำลังพิมพ์จนเหลือกว้างไม่กี่คำ และคีย์บอร์ดมือถือมีอิโมจิของตัวเองอยู่แล้ว
const REPLY_FORMAT_BTN =
  "h-7 w-7 shrink-0 flex items-center justify-center rounded-full text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] [@media(pointer:coarse)]:hidden";
/** ปุ่มอีโมจิบนจอสัมผัส (ข้างปุ่ม + ฝั่งซ้าย) — สูง 40px กว้าง 32px ไม่ห่างจนเปลืองที่
 * ปุ่มส่งอยู่ขวาสุดคนเดียว ไม่มีปุ่มอื่นติดกันให้แตะพลาด */
const REPLY_TOUCH_BTN = "[@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-8";

/** แท็กใหม่ถึงเราแดงนานเท่านี้ แล้วหาย (ผู้ใช้ 10/11/2569) */
const MENTION_RED_MS = 60_000;
const MENTION_SEEN_MAX = 3000;
const mentionSeenCache = new Map<string, Set<string>>();
/** `${userId}|${key}` → เวลาที่เริ่มแดง (นับ 1 นาทีต่อเนื่อง แม้การ์ดถูกวาดใหม่) */
const mentionFirstShown = new Map<string, number>();
/** การ์ดถูกถอด → รอ tick ถัดไปค่อยนับว่าเห็นแล้ว (กลับมาทันที = ยกเลิก) */
const mentionPendingExpire = new Map<string, ReturnType<typeof setTimeout>>();

/** แท็กที่เห็นแล้ว (ไม่แดงอีก) ของผู้ใช้คนนี้ในเครื่องนี้ — อ่าน localStorage ครั้งแรกครั้งเดียว อ่านไม่ได้ = เริ่มว่าง */
function mentionSeenStore(userId: string): Set<string> {
  let set = mentionSeenCache.get(userId);
  if (!set) {
    set = new Set();
    try {
      const raw = typeof window === "undefined" ? null : window.localStorage.getItem(`report-mention-seen:${userId}`);
      if (raw) for (const k of JSON.parse(raw) as string[]) set.add(k);
    } catch {
      /* ไม่มี localStorage — จำแค่ในแท็บนี้ */
    }
    mentionSeenCache.set(userId, set);
  }
  return set;
}

function markMentionsSeen(userId: string, keys: string[]) {
  const set = mentionSeenStore(userId);
  for (const k of keys) set.add(k);
  try {
    window.localStorage.setItem(`report-mention-seen:${userId}`, JSON.stringify([...set].slice(-MENTION_SEEN_MAX)));
  } catch {
    /* เต็ม/ถูกบล็อก — ยังจำในแท็บนี้ */
  }
}

export function ReportCard({
  post,
  topic,
  highlighted,
  highlightReplyId,
  topicBadge,
  onOpenTask,
  newBeforeReplyId,
  openReplies,
  priorityImages,
}: {
  post: ReportPost;
  topic: ReportTopic;
  /** โพสต์ล่าสุดท้ายฟีด (สิ่งแรกที่เห็น) — โหลดรูปก่อนรูปอื่น (LCP) */
  priorityImages?: boolean;
  highlighted?: boolean;
  /** A specific reply to scroll to and flash on mount — from a "copy link" deep link that pointed at one comment, not just the post. */
  highlightReplyId?: string | null;
  /** "ทีมพัฒนา › เช็คอินประจำวัน" breadcrumb tag in the post's own header —
   * only ภาพรวมทั้งหมด passes this (V3): inside a single room's own feed the
   * topic is already implicit from the room you're looking at. */
  topicBadge?: { label: string; onClick: () => void };
  /** "เปิดเป็นงาน" — opens the Task Board's detail sheet in place, for a post
   * already linked to a task. Absent means the page hosting this card hasn't
   * wired up a task sheet, so the menu item silently no-ops. */
  onOpenTask?: (taskId: string) => void;
  /** ป้าย NEW อยู่เหนือคำตอบนี้ — ทั้งห้องมีป้ายเดียว ฟีดเป็นคนบอกว่าอยู่ตรงไหน */
  newBeforeReplyId?: string | null;
  /** มีคำตอบใหม่ — กางเธรดให้ตั้งแต่เปิดห้อง */
  openReplies?: boolean;
}) {
  const tr = useMoreUiTx();
  const tx = useReportFeedTx();
  const ceo = useCeoTitle();
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const replyTargeted = !!highlighted && !!highlightReplyId && post.replies.some((r) => r.id === highlightReplyId);
  const maxImages = useAttachmentSettingsStore((s) => s.settings.maxImagesPerReportPost);
  const toggleReaction = useReportFeedStore((s) => s.toggleReaction);
  const addStickerReaction = useReportFeedStore((s) => s.addStickerReaction);
  const removeStickerReaction = useReportFeedStore((s) => s.removeStickerReaction);
  const stickers = useStickerStore((s) => s.stickers);
  const addReply = useReportFeedStore((s) => s.addReply);
  const editReplyAction = useReportFeedStore((s) => s.editReply);
  const deleteReplyAction = useReportFeedStore((s) => s.deleteReply);
  const toggleReplyReaction = useReportFeedStore((s) => s.toggleReplyReaction);
  const removePost = useReportFeedStore((s) => s.removePost);
  const editPost = useReportFeedStore((s) => s.editPost);
  const togglePin = useReportFeedStore((s) => s.togglePin);
  const setLateBadgeHidden = useReportFeedStore((s) => s.setLateBadgeHidden);
  const toggleSave = useReportFeedStore((s) => s.toggleSave);
  const toggleUnread = useReportFeedStore((s) => s.toggleUnread);
  const setPostLinkedTask = useReportFeedStore((s) => s.setPostLinkedTask);
  const submitterGroups = useReportFeedStore((s) => s.submitterGroups);
  const exemptions = useReportComplianceExemptions();
  const allTags = useReportTagStore((s) => s.tags);
  const postTags = allTags.filter((t) => post.tagIds.includes(t.id));
  const author = getUser(post.authorId);
  // ป้ายแผนกของผู้โพสต์ — โชว์เฉพาะห้องที่เปิดรับหลายแผนก (ไม่ได้ล็อกไว้แค่
  // แผนกเดียวใน `visibility.departmentIds`) เพราะห้องแบบนั้นเท่านั้นที่ป้าย
  // นี้มีประโยชน์จริง (ห้องล็อกแผนกเดียวรู้อยู่แล้วว่าทุกคนแผนกไหน ติดป้ายซ้ำ
  // เปล่า ๆ) — ใช้ได้กับห้องรวมทุกแผนกทั่วไป (เช่นห้อง "Daily-report" ที่ทุก
  // แผนกโพสต์ปนกัน) โดยไม่ต้องเพิ่ม field ใหม่ในหัวข้อเลย
  const authorDeptId = author?.departmentId;
  const showAuthorDept = !topic.visibility?.departmentIds || topic.visibility.departmentIds.length !== 1;
  const authorDept = showAuthorDept && authorDeptId ? departments.find((d) => d.id === authorDeptId) : undefined;
  const isOwn = post.authorId === viewingAsUserId;
  const isSaved = post.savedBy.includes(viewingAsUserId);
  const isUnread = post.unreadFor.includes(viewingAsUserId);
  // แท็กถึงเรา = แดงแค่ช่วงสั้น ๆ (ผู้ใช้ 10/11/2569 "แสดงสีแดงแค่ 1 นาทีพอ เปลี่ยนหน้าแล้วให้หายไป ตอนนี้โพสไหนมีแท็กแดงหมด มองยาก")
  // แดงเฉพาะแท็ก "ใหม่" — ยังไม่อ่านตอนเปิดห้อง หรือเข้ามาระหว่างเปิดค้างไว้ · ครบ 1 นาที / เปลี่ยนห้อง / ออกจากหน้า = หาย
  // และจำไว้ในเครื่อง (report-mention-seen) กลับมาก็ไม่แดงอีก · แท็กเก่าที่อ่านแล้วไม่แดงเลย
  const mentionItems = useMemo(() => {
    const items: { key: string; unread: boolean }[] = [];
    if (!isOwn && post.sections.some((sec) => sec.bullets.some((b) => textMentionsUser(b, viewingAsUserId, topic)))) {
      items.push({ key: `p:${post.id}`, unread: post.unreadFor.includes(viewingAsUserId) });
    }
    for (const r of post.replies) {
      if (r.authorId !== viewingAsUserId && textMentionsUser(r.body, viewingAsUserId, topic)) {
        items.push({ key: `r:${r.id}`, unread: (r.unreadFor ?? []).includes(viewingAsUserId) });
      }
    }
    return items;
  }, [isOwn, post.id, post.sections, post.replies, post.unreadFor, viewingAsUserId, topic]);
  const [readMentionsAtOpen] = useState(() => new Set(mentionItems.filter((m) => !m.unread).map((m) => m.key)));
  const [, setMentionTick] = useState(0);
  const seenMentions = mentionSeenStore(viewingAsUserId);
  const freshMentionSig = mentionItems
    .map((m) => m.key)
    .filter((k) => !readMentionsAtOpen.has(k) && !seenMentions.has(k))
    .join("|");
  useEffect(() => {
    if (!freshMentionSig) return;
    const keys = freshMentionSig.split("|");
    const now = Date.now();
    let firstShown = now;
    for (const k of keys) {
      const id = `${viewingAsUserId}|${k}`;
      clearTimeout(mentionPendingExpire.get(id));
      mentionPendingExpire.delete(id);
      if (!mentionFirstShown.has(id)) mentionFirstShown.set(id, now);
      firstShown = Math.min(firstShown, mentionFirstShown.get(id)!);
    }
    const timer = setTimeout(() => {
      markMentionsSeen(viewingAsUserId, keys);
      setMentionTick((n) => n + 1);
    }, Math.max(0, firstShown + MENTION_RED_MS - now));
    // เปลี่ยนห้อง / ออกจากหน้า (การ์ดถูกถอด) = ถือว่าเห็นแล้ว ไม่แดงอีก
    // เลื่อนไป tick ถัดไป — ถ้าการ์ดกลับมาทันที (React StrictMode ถอด-ใส่ซ้ำ / แท็กใหม่เพิ่มเข้ามา) ยกเลิกได้ทัน
    return () => {
      clearTimeout(timer);
      for (const k of keys) {
        const id = `${viewingAsUserId}|${k}`;
        mentionPendingExpire.set(
          id,
          setTimeout(() => {
            mentionPendingExpire.delete(id);
            markMentionsSeen(viewingAsUserId, [k]);
          }, 0)
        );
      }
    };
  }, [freshMentionSig, viewingAsUserId]);
  const mentionRed = freshMentionSig !== "";
  const postDay = localDateStr(new Date(post.createdAt));
  // Scoped to this post's own author, not just "some cutoff was active that
  // day" — a round only obligates the people it actually names as
  // submitters (that's the entire point of "แยกผู้ต้องส่งออกจากผู้เห็นห้อง").
  // Badging anyone who happens to post — an admin doing QA, a manager just
  // dropping a note — as "✓ ตรงเวลา" implied they'd fulfilled an obligation
  // they never had ("ทำไมคนอื่นขึ้นแบบนี้ด้วยละ ต้องขึ้นเฉพาะคนที่ต้องส่ง").
  const postDayCutoffs = roundsForUserOnDay(topic, post.authorId, postDay, submitterGroups);
  // The poster's own explicit round choice (C4's composer picker) wins over
  // guessing from the timestamp — a 10:00 post is genuinely ambiguous
  // between "รอบ 9 สาย" and "รอบ 11 ก่อนเวลา" by time alone, which is exactly
  // why the picker exists. Falls back to the full time-window guess
  // (`postDayCutoffs`) for posts with no `roundId` (made before this field
  // existed, or filed under a round that's since stopped applying to this
  // user/day) rather than badging nothing at all.
  const allPosts = useReportFeedStore((s) => s.posts);
  // โพสต์ทั้งวันของคนนี้ในห้องนี้ — โพสต์ที่ไม่ได้เลือกรอบ (เช่นวันที่เคยถือเป็นวันหยุด กล่องโพสต์
  // เลยไม่ให้เลือก) ตัดสินรอบจากทั้งวัน: เข้ารอบที่เลยเวลาแต่ยังค้างก่อน (attributePostToRound)
  // ตัวเดียวกับที่แดชบอร์ด/ตัวหักคะแนนใช้ ป้ายกับคะแนนจึงตรงกัน
  const authorDayPosts = allPosts.filter(
    (p) =>
      p.topicId === post.topicId &&
      p.authorId === post.authorId &&
      !p.excludeFromSubmission &&
      localDateStr(new Date(p.createdAt)) === postDay
  );
  const guessedRound =
    !post.roundId && !post.excludeFromSubmission ? attributePostToRound(post, postDayCutoffs, authorDayPosts) : null;
  const explicitRound = post.roundId
    ? postDayCutoffs.filter((r) => r.id === post.roundId)
    : guessedRound
      ? [guessedRound]
      : [];
  // A poster exempt that day (approved leave/day-off/holiday — same
  // isExemptDate the dashboard's "ต้องส่งวันนี้" count already excludes them
  // from) had no real obligation to meet, so badging their voluntary post
  // "✓ ตรงเวลา" read as the system having required it anyway — confusing
  // when the header right above already shows 0 ต้องส่ง for the day. Same
  // "no badge at all" treatment as excludeFromSubmission below.
  // ignoreLegacyHolidays: วันหยุดเก่าก่อนเปลี่ยนกติกา (เช่น 13/10/2569) โพสต์ที่ส่งมาขึ้นป้ายรอบตามปกติ
  // แม้รอบที่ไม่ได้ส่งวันนั้นจะไม่ถูกนับว่าไม่ส่ง (ดู legacyHolidayDates)
  const postDayExempt = isExemptDate(exemptions, post.authorId, postDay, { ignoreLegacyHolidays: true });
  // วันหยุด/ลาที่ OT อนุมัติแล้ว — นับเป็นวันทำงาน (postDayExempt = false) + ขึ้นป้าย "ทำ OT วันนี้" ให้รู้ว่าทำไมต้องส่ง
  const postDayOt = isOtOnDayOff(exemptions, post.authorId, postDay);
  // "ไม่นับเป็นการส่ง daily" (excludeFromSubmission) drops this post out of
  // round candidacy entirely — no ตรงเวลา/สาย badge, same as if it were
  // never posted for compliance purposes (see postsForDay in
  // report-feed-compliance.ts, the actual counting choke point this mirrors).
  // รอบรายสัปดาห์/รายเดือน "ไม่ยกเว้น" วันหยุด/ลา (roundIgnoresDateExemptions — product decision เดียวกับที่ตัว
  // นับการส่งใน report-feed-compliance.ts ใช้: "ให้ส่งวันเดิมไม่ว่าคนนั้นจะหยุดแบบไหนก็ตาม") — คนที่หยุดวันนั้นแต่ส่ง
  // รายงานรายสัปดาห์เข้ามา ต้องขึ้น "ตรงเวลา/ส่งเกินกำหนด · <ชื่อรอบ>" เหมือนวันปกติ ไม่ใช่ถูกมองว่าไม่ต้องส่ง
  // (เดิมบัตรนี้ถือว่า "ยกเว้นทุกรอบ" พอผู้โพสต์หยุด ขัดกับหัวห้องที่ยังนับ "ต้องส่ง 1")
  const roundsStillDue = postDayCutoffs.filter((r) => roundIgnoresDateExemptions(r));
  const explicitDueRound = post.roundId ? roundsStillDue.filter((r) => r.id === post.roundId) : [];
  const roundCandidates = post.excludeFromSubmission
    ? []
    : postDayExempt
      ? // วันหยุด/ลา: ดูเฉพาะรอบที่ยังต้องส่งอยู่ (รายสัปดาห์/เดือน) — ถ้าโพสต์นี้ระบุรอบรายวันไว้ ไม่นับ
        post.roundId
        ? explicitDueRound
        : roundsStillDue
      : explicitRound.length > 0
        ? explicitRound
        : postDayCutoffs;
  // Judge this post against the round's time AS IT WAS when this post was
  // actually sent (roundTimeAtSubmission), not whatever the round's time
  // has since been edited to — otherwise moving a room's 09:00 round to a
  // different time retroactively flips every old post that already
  // satisfied the original schedule into "ส่งช้า". Only applies to `post`'s
  // own explicit round (there's nothing to override when guessing from the
  // full `postDayCutoffs` set); posts made before this field existed have no
  // snapshot and keep falling back to the round's live time, same as always.
  const roundCandidatesAtSubmission = roundCandidates.map((r) =>
    r.id === post.roundId && post.roundTimeAtSubmission ? { ...r, time: post.roundTimeAtSubmission } : r
  );
  // Unhidden lateness, purely to decide whether "ซ่อนป้ายส่งช้า" belongs in
  // the "..." menu at all — no point offering it on a post that was never
  // late in the first place.
  const rawLateCutoff = lateCutoffFor(post.createdAt, roundCandidatesAtSubmission);
  // Owner-only override (ReportPost.lateBadgeHidden) — suppresses BOTH
  // badges outright rather than falling through to "ตรงเวลา" once lateCutoff
  // is nulled out, since the post genuinely wasn't on time; the point is to
  // stop asserting either label, not to overstate it as on-time.
  // ระบบล่มช่วงกำหนดส่งของรอบนี้ (report-outage.ts) — โพสต์ตอนระบบกลับมาไม่นับว่าสาย ขึ้นเป็นตรงเวลาของรอบนั้น
  // (ตรงกับแดชบอร์ด/คะแนน ที่ roundComplianceStatus นับรอบช่วงล่มที่ส่งมาแล้วว่าตรงเวลา)
  const outageCutoff = rawLateCutoff && roundInOutage(rawLateCutoff, postDay) ? rawLateCutoff : null;
  const lateCutoff = post.lateBadgeHidden || outageCutoff ? null : rawLateCutoff;
  const onTimeCutoff =
    outageCutoff ?? (!lateCutoff && !post.lateBadgeHidden ? onTimeCutoffFor(post.createdAt, roundCandidatesAtSubmission) : null);
  const weeklyMonthlyGraceDays = useReportPenaltySettingsStore((s) => s.weeklyMonthlyGraceDays);
  const earlySubmitDays = useReportPenaltySettingsStore((s) => s.earlySubmitDays);
  // โพสต์ที่เลือกรอบรายสัปดาห์/รายเดือนไว้ก่อนวันครบกำหนด (ช่วงส่งล่วงหน้า — earlyDueDayOf)
  const earlyFor = (() => {
    if (!post.roundId || post.excludeFromSubmission || post.retroFor) return null;
    const round = effectiveRoundsOf(topic).find((r) => r.id === post.roundId);
    const due = round ? earlyDueDayOf(round, postDay, earlySubmitDays) : null;
    if (!round || !due) return null;
    const [, m, dd] = due.split("-");
    return { round, dueLabel: `${dd}/${m}` };
  })();
  /*
   * รายงานรายสัปดาห์/รายเดือนที่ส่งตามหลังวันครบกำหนด (ภายใน "เผื่อเวลา") — วันที่โพสต์
   * ไม่มีรอบนั้นวิ่ง (Weekly ครบวันพฤหัส โพสต์วันเสาร์) ป้ายด้านบนเลยไม่เจอรอบให้เทียบ โพสต์
   * ไม่มีป้ายอะไรเลย ทั้งที่แดชบอร์ด/คะแนนนับเป็น "ส่งช้า" ("ส่งรีพอตวีคลี่ช้า แต่ไม่ขึ้น
   * เลยกำหนด") — หาวันครบกำหนดย้อนหลังในช่วงเผื่อเวลา แบบเดียวกับตัวตัดสินใน
   * report-feed-compliance.ts (roundComplianceStatus) และตัวหักคะแนนฝั่งเซิร์ฟเวอร์
   */
  const graceLate = (() => {
    if (lateCutoff || onTimeCutoff || post.lateBadgeHidden || post.excludeFromSubmission) return null;
    if (weeklyMonthlyGraceDays <= 0) return null;
    const topicRounds = effectiveRoundsOf(topic);
    for (let back = 1; back <= weeklyMonthlyGraceDays; back++) {
      const d = new Date(`${postDay}T00:00:00`);
      d.setDate(d.getDate() - back);
      const dueDay = localDateStr(d);
      const due = roundsForUserOnDay(topic, post.authorId, dueDay, submitterGroups).find(
        (r) => roundFrequencyOf(r) !== "daily" && (post.roundId ? post.roundId === r.id : topicRounds.length === 1)
      );
      if (!due) continue;
      // มีโพสต์ของรอบนี้ก่อนหน้าแล้ว (ตั้งแต่วันครบกำหนดจนถึงก่อนโพสต์นี้) = โพสต์นั้นเป็นตัวที่นับ ไม่ต้องขึ้นซ้ำ
      const earlier = allPosts.some(
        (p) =>
          p.id !== post.id &&
          p.topicId === post.topicId &&
          p.authorId === post.authorId &&
          !p.excludeFromSubmission &&
          localDateStr(new Date(p.createdAt)) >= dueDay &&
          p.createdAt < post.createdAt
      );
      if (earlier) return null;
      const [, m, dd] = dueDay.split("-");
      return { round: due, dueLabel: `${dd}/${m}` };
    }
    return null;
  })();
  // Once you're past a cutoff, *every* post you make that day gets flagged
  // "ส่งช้า" — technically true of each one, but posting twice just repeated
  // the same fact back and read as if something new had gone wrong each
  // time ("จะแสดงแค่ส่งช้าอันเดียวสิ...โพสอีกมันก็เด้งขึ้นว่าโพสช้าอีกอัน").
  // Only the earliest post by this author, in this room, under this same
  // round, on this same day actually shows the badge — later ones already
  // said it once.
  // Also suppressed when a DIFFERENT post that same day already satisfied
  // this exact round on time — the round's own compliance status
  // (roundComplianceStatus in report-feed-compliance.ts) already counts the
  // day as "ตรงเวลา" the moment any one post beats the cutoff, so a later
  // post badging itself "ส่งช้า" read as a real miss when the obligation was
  // already met ("จะเตือนทำไมถ้ามันส่งไปแล้ว...ถ้าไม่ยกเลิกหรือลบโพสที่ถูก
  // นับไปแล้ว"). Order doesn't matter here (unlike the late-vs-late dedup
  // above) — a cutoff is a fixed clock time each day, not "whoever posted
  // first," so an on-time post counts regardless of whether it landed before
  // or after this one.
  // Which round `p` counts against, same attribution the compliance counting
  // (pendingToday/roundComplianceStatus) already uses — `p`'s own explicit
  // roundId first, only guessing from its time when that's absent. The dedup
  // checks below used to guess every other post's round from time alone
  // (lateCutoffFor/onTimeCutoffFor against the full postDayCutoffs set),
  // which ignored roundId entirely — once every round for the day was
  // already overdue, that guess collapsed onto whichever cutoff was latest,
  // so a second post explicitly filed under a *different*, earlier round
  // read as "the same round, again" and had its own ตรงเวลา/สาย badge wrongly
  // swallowed ("มีหลายรอบ...ก็ไม่ขึ้นเลยสิ มันต้องขึ้นรอบใครรอบมันสิ").
  function roundIdOf(p: ReportPost): string | null {
    return p.excludeFromSubmission ? null : (attributePostToRound(p, postDayCutoffs, authorDayPosts)?.id ?? null);
  }
  function isLateForRound(p: ReportPost, roundId: string): boolean {
    if (p.lateBadgeHidden) return false;
    const round = postDayCutoffs.find((r) => r.id === roundId);
    if (!round) return false;
    // Same snapshot-over-live-time preference as roundCandidatesAtSubmission
    // above, generalized to whichever post `p` this is checking (the dedup
    // logic above calls this on other posts by the same author that day too).
    const time = p.roundId === roundId && p.roundTimeAtSubmission ? p.roundTimeAtSubmission : round.time;
    const created = new Date(p.createdAt);
    const [h, m] = time.split(":").map(Number) as [number, number];
    return created.getHours() * 60 + created.getMinutes() > h * 60 + m;
  }
  const roundAlreadySatisfiedOnTime =
    !!lateCutoff &&
    allPosts.some(
      (p) =>
        p.id !== post.id &&
        p.topicId === post.topicId &&
        p.authorId === post.authorId &&
        localDateStr(new Date(p.createdAt)) === localDateStr(new Date(post.createdAt)) &&
        roundIdOf(p) === lateCutoff.id &&
        !isLateForRound(p, lateCutoff.id)
    );
  const isFirstLateOfRound =
    !lateCutoff ||
    (!roundAlreadySatisfiedOnTime &&
    !allPosts.some(
      (p) =>
        p.id !== post.id &&
        p.topicId === post.topicId &&
        p.authorId === post.authorId &&
        localDateStr(new Date(p.createdAt)) === localDateStr(new Date(post.createdAt)) &&
        roundIdOf(p) === lateCutoff.id &&
        isLateForRound(p, lateCutoff.id) &&
        new Date(p.createdAt).getTime() < new Date(post.createdAt).getTime()
    ));
  // Same dedup, mirrored for the positive badge — posting twice before the
  // same round's deadline doesn't mean "on time" twice over, it means the
  // round was already satisfied by whichever post got there first
  // ("ถ้าส่งไปแล้วรอบ 2 จะไม่แสดงที่ขึ้นว่าส่งตรงรอบแล้วสิ"). Without this,
  // every post that day kept re-confirming the same already-met deadline.
  const isFirstOnTimeOfRound =
    !onTimeCutoff ||
    !allPosts.some(
      (p) =>
        p.id !== post.id &&
        p.topicId === post.topicId &&
        p.authorId === post.authorId &&
        localDateStr(new Date(p.createdAt)) === localDateStr(new Date(post.createdAt)) &&
        roundIdOf(p) === onTimeCutoff.id &&
        !isLateForRound(p, onTimeCutoff.id) &&
        new Date(p.createdAt).getTime() < new Date(post.createdAt).getTime()
    );

  const [replyText, setReplyText] = useState("");
  const [replyImages, setReplyImages] = useState<ReportPostImage[]>([]);
  const [replyHighlight, setReplyHighlight] = useState<string | undefined>(undefined);
  const [replyUploading, setReplyUploading] = useState(false);
  const [replyColorPickerOpen, setReplyColorPickerOpen] = useState(false);
  const replyEditorRef = useRef<HTMLDivElement>(null);
  // ป้ายรอบ (ตรงเวลา ฯลฯ) อยู่แถวหัวโพสต์เมื่อแถวนั้นกว้างพอ ไม่งั้นย้ายไปมุมขวาล่าง — วัดจาก
  // ความกว้างของแถวจริง ไม่ใช่ความกว้างหน้าต่าง: คอมที่ย่อหน้าต่าง/เปิดแถบข้างยังมีที่เหลือพอ
  // (เดิมใช้ breakpoint sm ของหน้าต่าง ย่อหน้าต่างบนคอมแล้วป้ายเด้งลงล่างทั้งที่แถวบนว่าง)
  const [headerRow, setHeaderRow] = useState<HTMLDivElement | null>(null);
  const [badgeInHeader, setBadgeInHeader] = useState(() => typeof window === "undefined" || window.innerWidth >= 500);
  useEffect(() => {
    if (!headerRow) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setBadgeInHeader(entry.contentRect.width >= HEADER_BADGE_MIN_WIDTH);
    });
    ro.observe(headerRow);
    return () => ro.disconnect();
  }, [headerRow]);
  // อิโมจิในช่องตอบกลับ (ปุ่ม 😊 หรือ Ctrl+E) — จำตำแหน่งเคอร์เซอร์ไว้ก่อนโฟกัสย้ายไปที่ป็อปอัป
  const [replyEmojiOpen, setReplyEmojiOpen] = useState(false);
  const replySelRef = useRef<Range | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement>(null);
  // ปุ่มรูปแยกจาก 📎 — รับเฉพาะรูป/วิดีโอ มือถือจึงเปิดคลังรูปของเครื่อง (ตารางรูปเต็มจอ ปัดหาได้) ทันที
  // แทนตัวจัดการไฟล์ที่ 📎 เปิด (รับเอกสารด้วย) — "กดรูปง่ายในทีเดียว มีแถบปัดรูดค้นหารูป มองเห็นเต็มจอ"
  const replyPhotoInputRef = useRef<HTMLInputElement>(null);
  const replyCameraInputRef = useRef<HTMLInputElement>(null);
  // มือถือ: ปุ่ม + (ซ้าย) เปิดเมนูแนบ รูปภาพ / ถ่ายรูป / ไฟล์ แบบ Discord — ปุ่มส่งอยู่ขวาคนเดียว
  const [replyAttachMenuOpen, setReplyAttachMenuOpen] = useState(false);
  // รูปจากปุ่มดินสอ (หน้าดูรูป) เพิ่งเข้ามาในช่องตอบกลับ — เลื่อนไปให้เห็น + กะพริบกรอบ
  const [replyAttachFlash, setReplyAttachFlash] = useState(false);
  function revealReplyAttachment() {
    setReplyAttachFlash(true);
    setTimeout(() => setReplyAttachFlash(false), 1900);
    requestAnimationFrame(() => {
      replyEditorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      replyEditorRef.current?.focus({ preventScroll: true });
    });
  }
  // @mention in the reply box — this composer never got the trigger/insert
  // mechanics the main post composer and Openchat's flat composer both have
  // (report-post-fields.tsx, openchat-feed.tsx), so typing "@" here did
  // nothing at all in Thread mode ("แบบ thread ไม่เห็น@และขึ้นเลย"). Same
  // marker format (`@[label](type:id)`, see report-feed-rich-text.tsx) and
  // detection logic as those two, just scoped to people/departments — this
  // component only has the one topic it's rendering into, not the full topic
  // list a room mention would need to search across.
  //
  // Users are filtered to who can actually see *this* room (same rule the
  // member-count button and RoomMembersDialog use) — the first version
  // listed the whole company directory regardless of room, which meant you
  // could @tag someone with no access to the conversation at all ("ต้อง
  // แสดงเฉพาะคนที่อยู่ในห้องนั้นไหม"). Departments stay unfiltered — a dept
  // mention is a notify-this-group action, not scoped to room membership.
  // รายชื่อ/แผนกโหลดมาทีหลังฟีดได้ (กลับเข้าโมดูลแล้วฟีดขึ้นทันที — 704b0c5) — ผูกไว้ให้รายการด้านล่างคำนวณใหม่เมื่อมาถึง
  // ไม่งั้นค้างเป็นรายชื่อตั้งต้น (มีแค่ตัวเอง): ส่งสติกเกอร์ได้แค่ให้ตัวเอง · @ ไม่เจอเพื่อนร่วมงาน
  const directoryVersion = useEmployeeStore((s) => s.employees);
  const departmentsVersion = useDepartmentStore((s) => s.departments);
  const replyMentionCandidates = useMemo<MentionItem[]>(
    () => [
      // Pinned first, same as the post composer's own copy of this — "@ทุกคน"
      // only ever reaches whoever can see *this* room (resolved at
      // notify-time, see textMentionsUser), never the whole company.
      { type: "everyone", id: EVERYONE_MENTION_ID, label: "ทุกคนในห้องนี้", sublabel: tx.raw("k1") },
      // @CEO — แจ้งเฉพาะคนที่ถือ role CEO และเห็นห้องนี้ (ไม่ต้องจำว่า CEO ชื่ออะไร) · ขึ้นเฉพาะเมื่อมี CEO ที่เห็นห้องนี้
      ...(directoryUsers.some((u) => u.isCeo && canSeeReportTopic(topic.visibility, u.id))
        ? [{ type: "role", id: CEO_MENTION_ID, label: ceo, sublabel: tx("k2", { p0: String(ceo) }) } as MentionItem]
        : []),
      ...directoryUsers
        .filter((u) => canSeeReportTopic(topic.visibility, u.id))
        .map((u): MentionItem => ({ type: "user", id: u.id, label: u.name, sublabel: u.role })),
      ...departments.map((d): MentionItem => ({ type: "dept", id: d.id, label: d.name, sublabel: tx.raw("k3") })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- directoryUsers/departments อ่านจาก store สองตัวนี้
    [topic.visibility, directoryVersion, departmentsVersion, tx]
  );
  const [replyMentionMenu, setReplyMentionMenu] = useState<{ query: string; rect: DOMRect; containerTop: number; containerBottom: number; index: number } | null>(null);

  function replyMentionMatches(query: string): MentionItem[] {
    const q = query.trim().toLowerCase();
    // No cap — the dropdown is its own scroll area, so a room with more than
    // 8 people used to just silently lose everyone past the 8th ("แท็กคนไม่ครบ").
    return q ? replyMentionCandidates.filter((m) => m.label.toLowerCase().includes(q)) : replyMentionCandidates;
  }

  function syncReplyMentionMenu(el: HTMLElement) {
    const trigger = detectMentionTrigger(el);
    setReplyMentionMenu(trigger ? { ...trigger, index: 0 } : null);
  }

  function insertReplyMention(item: MentionItem) {
    const el = replyEditorRef.current;
    if (!el || !insertMentionChip(el, item)) return;
    setReplyMentionMenu(null);
    setReplyText(htmlEditorToBulletsText(el));
  }
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [stickerUndo, setStickerUndo] = useState<StickerUndo | null>(null);
  const [deleteReplyTarget, setDeleteReplyTarget] = useState<string | null>(null);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  // Which emoji's reactor list is open (Discord-style "who reacted" popup —
  // "คลิกเพื่อเข้าไปดูว่าใครกดมาได้ประมานของดิสครอด"). Adding a reaction still
  // goes through the picker button above; clicking an existing pill now opens
  // this list instead of silently toggling, so removing your own reaction is
  // a deliberate "ยกเลิก" inside the list, not an easy-to-misclick same-spot tap.
  const [reactionListEmoji, setReactionListEmoji] = useState<string | null>(null);
  const [pendingSticker, setPendingSticker] = useState<Sticker | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // "อันไหนใช้งานบ่อยก็เด้งมาข้างหน้า" — per-browser usage tally (see
  // sticker-usage-store.ts), covers both the plain emoji row and the scored
  // sticker row in the picker below.
  const stickerUsageCounts = useStickerUsageStore((s) => s.counts);
  const bumpStickerUsage = useStickerUsageStore((s) => s.bump);
  const sortedReactionEmojis = useMemo(
    () => sortByUsage(reactionEmojis, (e) => `emoji:${e}`, stickerUsageCounts),
    [stickerUsageCounts]
  );
  const sortedStickers = useMemo(
    () => sortByUsage(stickers, (s) => `sticker:${s.id}`, stickerUsageCounts),
    [stickers, stickerUsageCounts]
  );
  // โชว์แค่ไม่กี่อันแรก (เรียงตามความถี่แล้ว) — ปุ่ม "…" ท้ายแถวกางตัวเลือกอิโมจิชุดเต็มในที่เดิม
  // (ReactionPicker) เดิม "…" กางได้แค่รายการ 38 อันของหน้านี้
  const REACTION_COLLAPSED_COUNT = 10;
  const visibleReactionEmojis = sortedReactionEmojis.slice(0, REACTION_COLLAPSED_COUNT);
  // สติกเกอร์มีคะแนนมีแถวของตัวเอง — ไม่ให้โผล่ในชุดเต็มอีก (กดแล้วมีผลไม่เท่ากัน จะงง)
  const stickerEmojis = useMemo(() => stickers.map((s) => s.emoji), [stickers]);
  // "แก้ได้เลยจากหน้านี้เป็นการแก้แบบเต็มๆเลย" — ทั้งปุ่มเฟืองและช่องว่าง "+"
  // เปิดตัวแก้ไขสติกเกอร์แบบเต็ม (StickerManagerPanel ตัวเดียวกับหน้าตั้งค่า)
  // ฝังอยู่ในป็อปอัปนี้ตรงๆ แทนที่ฟอร์มเพิ่มอย่างเดียวแบบย่อเดิม (บ่นว่า "มัน
  // น้อยไป งง") และแทนที่ไดอะล็อกแยกต่างหากเดิม (ไม่ต้องเปิดหน้าต่างซ้อน)
  const [stickerEditorOpen, setStickerEditorOpen] = useState(false);
  // Touch's combined react/reply/edit/more menu — separate from moreOpen
  // (the hover toolbar's own "..." submenu) since the two triggers are
  // mutually exclusive by media query and would otherwise fight over the
  // same open/close state.
  const [touchMenuOpen, setTouchMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  /*
   * ส่งสติกเกอร์ให้ใคร — เดิมเข้าเจ้าของโพสต์เสมอ หัวหน้าที่เปิดกระทู้เองเลยหักได้แต่ตัวเอง
   * ("เปิดกระทู้แล้วหักให้คนอื่นด้วย") ⇒ เลือกได้ **ทุกคนที่เห็นห้องนี้ ยกเว้น CEO**
   * ("น่าจะเลือกได้ทุกคนที่เห็นห้องนั้นยกเว้น ceo") · เรียงคนที่เกี่ยวกับโพสต์ขึ้นก่อน (เจ้าของ →
   * คนที่ถูกแท็กในโพสต์/คำตอบ → คนที่ตอบ) แล้วค่อยคนอื่นในห้องตามชื่อ · ติ๊กเจ้าของโพสต์ไว้ก่อน
   * ยกเว้นเจ้าของคือตัวเอง (หรือ CEO) · หลายคน = ติดให้ทีละคน (คะแนนเต็มต่อคน) เหมือนงานกลุ่ม
   */
  const stickerTargets = useMemo(() => {
    const involved: string[] = [post.authorId];
    for (const s of post.sections) for (const b of s.bullets) involved.push(...taggedUserIds(b, topic));
    for (const r of post.replies) involved.push(r.authorId, ...taggedUserIds(r.body, topic));
    const rank = new Map<string, number>();
    involved.forEach((id, i) => {
      if (!rank.has(id)) rank.set(id, i);
    });
    return directoryUsers
      .filter((u) => !u.isCeo && canSeeReportTopic(topic.visibility, u.id))
      .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.name.localeCompare(b.name, "th"))
      .map((u) => ({ id: u.id, name: u.id === viewingAsUserId ? tx("k4", { p0: String(u.name) }) : u.name }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- directoryUsers อ่านจาก store นี้
  }, [post.authorId, post.sections, post.replies, topic, viewingAsUserId, directoryVersion, tx]);
  function confirmPostSticker(targetUserIds?: string[]) {
    if (!pendingSticker) return;
    // ไม่มีตัวเลือก (คนในห้องเหลือคนเดียว) = คนนั้น · ไม่มีใครเลือกได้เลย (เช่นห้องมีแต่ CEO) = ไม่ส่ง
    const ids =
      targetUserIds && targetUserIds.length > 0 ? targetUserIds : stickerTargets.length === 1 ? [stickerTargets[0]!.id] : [];
    if (ids.length === 0) {
      toast.error(tx.raw("k5"));
      setPendingSticker(null);
      return;
    }
    for (const id of ids) addStickerReaction(post.id, pendingSticker.id, viewingAsUserId, id);
    showStickerToast(pendingSticker, post.title, "โพสต์");
    setPendingSticker(null);
  }
  const taskOpener = useReportTaskOpener(topic, onOpenTask);
  const workOrderOpener = useReportWorkOrderOpener(topic);
  const [showFull, setShowFull] = useState(false);
  const [editing, setEditing] = useState(false);
  // Collapsed comment box's formatting toolbar (B/I/U/link/highlight) only
  // shows once the input actually has focus — attach/send stay visible
  // either way so the box still reads as "you can reply here" at rest.
  const [replyFocused, setReplyFocused] = useState(false);
  // กล่องตอบ "กาง" = กำลังพิมพ์อยู่ หรือมีข้อความค้างไว้ (รูปทรง/การจัดวางต้องเหมือนกันทั้งสองกรณี)
  const replyExpanded = replyFocused || replyText.trim() !== "";
  const [repliesExpanded, setRepliesExpanded] = useState(!!openReplies);
  // คนอื่นตอบโพสต์ "ของเรา" — บรรทัดการตอบกลับเป็นสีแดง + ป้าย "ใหม่ N" จนกว่าจะกางเธรดอ่าน (ผู้ใช้ 10/11/2569)
  // จดตอนเปิดห้องว่าคำตอบไหนอ่านแล้ว (เปิดห้องแล้วระบบล้าง "ยังไม่อ่าน" ทันที ดูตรง ๆ จะไม่ทันเห็น) ·
  // คำตอบที่เข้ามาระหว่างเปิดห้องค้างไว้นับเป็นใหม่ด้วย · กางเธรดแล้ว = อ่านหมด
  const [seenReplyIds, setSeenReplyIds] = useState<Set<string>>(
    () => new Set(post.replies.filter((r) => openReplies || r.authorId === viewingAsUserId || !r.unreadFor?.includes(viewingAsUserId)).map((r) => r.id))
  );
  const newRepliesOnMine =
    post.authorId === viewingAsUserId ? post.replies.filter((r) => r.authorId !== viewingAsUserId && !seenReplyIds.has(r.id)).length : 0;
  const markRepliesSeen = () => setSeenReplyIds(new Set(post.replies.map((r) => r.id)));
  // Teams-style "Reply in thread" — replies + the compose box used to render
  // unconditionally under every single post (a permanently-open text box on
  // a room with 50 posts read as a wall of empty input fields, not a chat
  // feed). Collapsed by default now; opens on the reply icon, the reply-
  // count link, or a deep link into a specific reply (see the effects below).
  const [threadOpen, setThreadOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [replyLightbox, setReplyLightbox] = useState<{ images: ReportPostImage[]; index: number; authorId: string; createdAt: string } | null>(null);
  // Which reply the box is currently answering, if any — shows a quoted
  // reference above the input and tags the new reply with replyToId.
  const [replyingTo, setReplyingTo] = useState<ReportPostReply | null>(null);
  // "reply" (clicked ตอบกลับ on a specific comment) vs "quote" (clicked
  // อ้างอิงโพสต์นี้ on the post itself) — same replyToId/banner machinery
  // underneath, but labeled differently so it's obvious which one this is,
  // instead of both reading as an identical generic "ตอบกลับ" tag.
  const [quoteKind, setQuoteKind] = useState<"reply" | "quote" | null>(null);
  // Whatever a quote block was just clicked to jump to (a reply id, or the
  // post's own id) — briefly flashed so it's obvious what "อ้างอิง" pointed
  // at, since scrolling alone can leave you unsure which item is the target.
  const [flashTargetId, setFlashTargetId] = useState<string | null>(null);

  const bulletCount = post.sections.reduce((n, s) => n + s.bullets.length, 0);
  const isLong = bulletCount > LONG_POST_BULLET_THRESHOLD;
  // Was `post.sections.slice(0, 2)` — capped by *section count*, from when a
  // post could carry several named sections. Posts are single-section only
  // now (the "+ เพิ่มหัวข้อย่อย" picker was removed), so slicing to "first 2
  // sections" always kept the one and only section in full — "ดูเพิ่มเติม"
  // showed up (bulletCount still over threshold) but toggling it did nothing
  // visible at all. Cap by *bullet count* within the section(s) instead, so
  // it still degrades correctly for any older multi-section post too.
  const visibleSections = useMemo(() => {
    if (!isLong || showFull) return post.sections;
    return clampSections(post.sections);
  }, [isLong, showFull, post.sections]);

  const activeReactions = activeReactionList(post.reactions, reactionEmojis);
  const reactionListUsers = activeReactions.find((r) => r.emoji === reactionListEmoji)?.users ?? [];
  const viewerInReactionList = reactionListEmoji !== null && reactionListUsers.includes(viewingAsUserId);

  // Teams-style collapsed thread summary ("การตอบกลับ 2 รายการ จาก Waratta-Nok
  // และ Kenika-bell") — asked for explicitly after a Teams screenshot showed
  // nothing but this one link until it's tapped, not even the most recent
  // reply. Names in order of first appearance, capped at 2 with "และอีก N คน"
  // once a thread has more distinct repliers than that.
  const replySummary = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const r of post.replies) {
      const name = getUser(r.authorId)?.name;
      if (name && !seen.has(name)) {
        seen.add(name);
        names.push(name);
      }
    }
    const shown = names.slice(0, 2);
    const extra = names.length - shown.length;
    const who = extra > 0 ? tx("k6", { p0: String(shown.join(", ")), p1: String(extra) }) : shown.join(tx.raw("k7"));
    return post.replies.length === 1
      ? tx("k8", { p0: String(who) })
      : tx("k9", { p0: String(post.replies.length), p1: String(who) });
  }, [post.replies, tx]);

  // Uses the browser's native bold/italic/underline so the reply box shows
  // real formatting live as you type, same as the post composer's editor —
  // instead of literal **/__ marker text sitting in a plain <input>.
  // htmlEditorToBulletsText serializes it back to the same marker text
  // renderRichBulletText expects once posted.
  function colorizeReply(kind: "c" | "h", hex: string | null) {
    const el = replyEditorRef.current;
    if (!el) return;
    applyTextColor(el, kind, hex);
    setReplyText(htmlEditorToBulletsText(el));
  }

  function execReplyFormat(command: string) {
    const el = replyEditorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false);
    setReplyText(htmlEditorToBulletsText(el));
  }

  // A bare http(s) URL is all renderRichBulletText needs to linkify a
  // reply — no separate marker syntax, so pasting/typing one directly works
  // the same as clicking this button.
  function insertReplyLink(url: string) {
    const el = replyEditorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand("insertText", false, url);
    setReplyText(htmlEditorToBulletsText(el));
  }

  function saveReplySelection() {
    const el = replyEditorRef.current;
    const sel = window.getSelection();
    if (el && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) replySelRef.current = sel.getRangeAt(0).cloneRange();
  }

  /** ใส่อิโมจิตรงเคอร์เซอร์เดิม (ไม่เคยคลิกช่องพิมพ์ = ต่อท้าย) */
  function insertReplyEmoji(emoji: string) {
    const el = replyEditorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    let range = replySelRef.current;
    if (!range || !el.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.execCommand("insertText", false, emoji);
    saveReplySelection();
    setReplyText(htmlEditorToBulletsText(el));
    bumpStickerUsage(`emoji:${emoji}`);
    setReplyEmojiOpen(false);
  }

  function submitReply() {
    if (!replyText.trim() && replyImages.length === 0) return;
    addReply(post.id, viewingAsUserId, replyText.trim(), {
      images: replyImages.length > 0 ? replyImages : undefined,
      highlightColor: replyHighlight,
      replyToId: replyingTo?.id,
    });
    setReplyText("");
    setReplyImages([]);
    setReplyHighlight(undefined);
    setReplyingTo(null);
    setQuoteKind(null);
    // The editor is uncontrolled (like the composer's), so clear its DOM too.
    if (replyEditorRef.current) replyEditorRef.current.innerHTML = "";
  }

  /** สติกเกอร์บริษัทส่งเป็นความคิดเห็นทันที (แบบ LINE) — ข้อความที่พิมพ์ค้างไว้ยังอยู่ในช่อง */
  function sendReplySticker(s: CompanySticker) {
    setReplyEmojiOpen(false);
    addReply(post.id, viewingAsUserId, "", {
      images: [{ id: `stk-${uuid()}`, url: s.url, name: s.name, mime: "image/webp", sticker: true }],
      replyToId: replyingTo?.id,
    });
    setReplyingTo(null);
    setQuoteKind(null);
  }

  function startReplyTo(reply: ReportPostReply) {
    setReplyingTo(reply);
    setQuoteKind("reply");
    setThreadOpen(true);
    requestAnimationFrame(() => replyEditorRef.current?.focus());
  }

  // Lets a reply quote the original post itself, not just another reply —
  // reuses the same replyingTo/quote-banner machinery by treating the post
  // as a reply-shaped { id, authorId, body }.
  function quotePost() {
    setReplyingTo({
      id: post.id,
      authorId: post.authorId,
      body: post.title,
      createdAt: post.createdAt,
    });
    setQuoteKind("quote");
    setThreadOpen(true);
    requestAnimationFrame(() => replyEditorRef.current?.focus());
    setMoreOpen(false);
  }

  // A quoted reference always points somewhere inside this same post (either
  // the post itself or one of its own replies), so this can stay a plain
  // local scroll — no cross-post lookup or page-level routing needed.
  //
  // Replies are all-or-nothing now (Teams-style: a collapsed summary link,
  // nothing rendered until it's expanded) — any reply target needs the
  // thread expanded first, or clicking a quote scrolled to nothing, silently,
  // since the element isn't in the DOM yet. Scroll happens on the next tick
  // once React's had a chance to render it.
  function jumpToQuote(id: string) {
    const needsExpand = id !== post.id && !repliesExpanded;
    if (needsExpand) setRepliesExpanded(true);
    const scroll = () => {
      const elId = id === post.id ? `report-post-${post.id}` : `report-reply-${id}`;
      document.getElementById(elId)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashTargetId(id);
      setTimeout(() => setFlashTargetId((cur) => (cur === id ? null : cur)), 2000);
    };
    if (needsExpand) {
      setTimeout(scroll, 0);
    } else {
      scroll();
    }
  }

  // A deep link to a reply that's currently folded away behind the
  // collapsed summary link needs the thread expanded before there's
  // anything to scroll to — runs first so the effect below finds the reply
  // already in the DOM once `repliesExpanded` flips true and it re-runs.
  useEffect(() => {
    if (!highlightReplyId || repliesExpanded) return;
    if (!post.replies.some((r) => r.id === highlightReplyId)) return;
    setThreadOpen(true);
    const timer = setTimeout(() => setRepliesExpanded(true), 0);
    return () => clearTimeout(timer);
  }, [highlightReplyId, repliesExpanded, post.replies]);

  // A "copy link" deep link that pointed at one specific reply (?reply=) —
  // same scroll+flash as clicking a quote, just triggered by the URL instead
  // of a click, and only for a reply that actually belongs to this post.
  useEffect(() => {
    if (!highlightReplyId) return;
    if (!post.replies.some((r) => r.id === highlightReplyId)) return;
    // Wait for the expand effect above to actually apply before scrolling —
    // otherwise the target reply isn't in the DOM yet to scroll to.
    if (!repliesExpanded) return;
    // Deferred a tick — jumpToQuote's setState must not run synchronously
    // inside the effect body itself.
    const timer = setTimeout(() => jumpToQuote(highlightReplyId), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightReplyId, repliesExpanded]);

  async function handleReplyFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    const available = Math.max(0, maxImages - replyImages.length);
    if (files.length > available) {
      toast.error(tx("k10", { p0: String(maxImages), p1: String(files.length - available) }));
    }
    setReplyUploading(true);
    const next: ReportPostImage[] = [];
    try {
      for (const file of Array.from(files).slice(0, available)) {
        const media = await uploadReportMedia(file);
        next.push({ id: `img-${uuid()}`, url: media.url, name: media.name, mime: media.mime, size: media.size, thumbUrl: media.thumbUrl ?? undefined });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx.raw("k11"));
    } finally {
      // Keep whatever uploaded successfully before the failure — no reason
      // to throw away images that already finished just because a later one broke.
      if (next.length > 0) setReplyImages((prev) => [...prev, ...next]);
      setReplyUploading(false);
      if (replyFileInputRef.current) replyFileInputRef.current.value = "";
    }
  }

  // Same fix as the post composer's handleImagePaste — a pasted screenshot
  // used to fall through to the browser's default paste (inserts a raw
  // inline <img>, which htmlEditorToBulletsText has no case for and just
  // drops), so route it through the real upload path instead.
  async function handleReplyImagePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (hasClipboardText(e.clipboardData)) {
      // วางเป็นข้อความล้วน (ตารางจาก Excel ฯลฯ ก็เช่นกัน) — ปล่อยให้เบราว์เซอร์วางเอง มันพา margin/ความกว้าง
      // ของต้นทางมาด้วย: ข้อความเยื้องเข้าไปครึ่งกล่อง กว้างเกินจนต้องเลื่อนซ้ายขวา ตัวอักษรแรกหลุดขอบ
      const text = e.clipboardData.getData("text/plain");
      if (!text) return;
      e.preventDefault();
      document.execCommand("insertText", false, text);
      setReplyText(htmlEditorToBulletsText(e.currentTarget));
      return;
    }
    const item = Array.from(e.clipboardData.items).find((it) => it.kind === "file" && it.type.startsWith("image/"));
    if (!item) return;
    e.preventDefault();
    const file = item.getAsFile();
    if (!file) return;
    if (replyImages.length >= maxImages) {
      toast.error(tx("k12", { p0: String(maxImages) }));
      return;
    }
    try {
      const media = await uploadReportMedia(file);
      setReplyImages((prev) => [...prev, { id: `img-${uuid()}`, url: media.url, name: file.name || "pasted-image.png", mime: media.mime, size: media.size, thumbUrl: media.thumbUrl ?? undefined }]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx.raw("k13"));
    }
  }

  function toggleChecklistItem(sectionId: string, bulletIndex: number) {
    const sections = post.sections.map((sec) => {
      if (sec.id !== sectionId) return sec;
      const bullets = sec.bullets.map((b, i) => {
        if (i !== bulletIndex) return b;
        if (b.startsWith(CHECKLIST_UNCHECKED)) return CHECKLIST_CHECKED + b.slice(CHECKLIST_UNCHECKED.length);
        if (b.startsWith(CHECKLIST_CHECKED)) return CHECKLIST_UNCHECKED + b.slice(CHECKLIST_CHECKED.length);
        return b;
      });
      return { ...sec, bullets };
    });
    editPost(post.id, { title: post.title, sections, images: post.images, tagIds: post.tagIds });
  }

  // With replyId, the link deep-links to that one comment (?reply=) instead
  // of just the post — same idea as Teams' parentMessageId, minus the
  // tenant/team/channel routing this single-tenant app doesn't need.
  function postUrl(replyId?: string) {
    const base = `${window.location.origin}${window.location.pathname}?topic=${topic.id}&post=${post.id}`;
    return replyId ? `${base}&reply=${replyId}` : base;
  }

  function copyLink(replyId?: string) {
    const url = postUrl(replyId);
    if (!navigator.clipboard) {
      toast.error(tx.raw("k14"));
    } else {
      navigator.clipboard
        .writeText(url)
        .then(() => toast.success(replyId ? tx.raw("k15") : tx.raw("k16")))
        .catch(() => toast.error(tx.raw("k14")));
    }
    setMoreOpen(false);
  }

  // Anyone opening this link needs their own login on this app either way
  // (it's not a public page) — the point of these buttons is just skipping
  // "copy link, switch app, paste" for people who already have access,
  // same as sharing any internal Notion/Confluence page link around.
  async function sharePost() {
    setMoreOpen(false);
    const url = postUrl();
    if (navigator.share) {
      try {
        await navigator.share({ title: post.title || tx.raw("k17"), url });
        return;
      } catch {
        // User cancelled the native share sheet, or the browser rejected it
        // (e.g. no user gesture in its eyes) — fall through to the picker
        // instead of leaving the click looking like it did nothing.
      }
    }
    setShareOpen(true);
  }

  function handleOpenAsTask() {
    setMoreOpen(false);
    setTouchMenuOpen(false);
    void taskOpener.openAsTask(post);
  }

  function openReplyLightbox(images: ReportPostImage[], index: number, authorId: string, createdAt: string) {
    setReplyLightbox({ images, index, authorId, createdAt });
  }

  // Shared between the hover toolbar's "..." submenu and the touch-only
  // combined menu — same items either way, just a different close callback
  // per trigger (setMoreOpen vs setTouchMenuOpen).
  function postMenuItems(close: () => void) {
    return (
      <>
        <MenuButton icon={ReplyIcon} label={tx.raw("k18")} onClick={quotePost} />
        <MenuButton icon={post.pinned ? PinOff : Pin} label={post.pinned ? tx.raw("k19") : tx.raw("k20")} onClick={() => { togglePin(post.id); close(); }} />
        <MenuButton
          icon={isSaved ? BookmarkCheck : Bookmark}
          label={isSaved ? tx.raw("k21") : tx.raw("k22")}
          onClick={() => { toggleSave(post.id, viewingAsUserId); close(); }}
        />
        <MenuButton icon={Link2} label={tx.raw("k23")} onClick={() => copyLink()} />
        <MenuButton icon={Share2} label={tx.raw("k24")} onClick={sharePost} />
        <MenuButton
          icon={ClipboardList}
          label={post.linkedTaskId ? tx.raw("k25") : tx.raw("k26")}
          onClick={handleOpenAsTask}
        />
        {workOrderOpener.canOpen && (
          <MenuButton icon={Wrench} label={tx.raw("k27")} onClick={() => { close(); workOrderOpener.open(post); }} />
        )}
        <MenuButton
          icon={isUnread ? Eye : EyeOff}
          label={isUnread ? tx.raw("k28") : tx.raw("k29")}
          onClick={() => { toggleUnread(post.id, viewingAsUserId); close(); }}
        />
        {/* Owner-only — see ReportPost.lateBadgeHidden's doc comment. Only
            offered on a post that's actually late (or already hidden), same
            reasoning as every other conditional item here — no point
            showing a toggle with nothing real to toggle. */}
        {isOwner(viewingAsUserId) && (rawLateCutoff || post.lateBadgeHidden) && (
          <MenuButton
            icon={post.lateBadgeHidden ? Shield : ShieldOff}
            label={post.lateBadgeHidden ? tx.raw("k30") : tx.raw("k31")}
            onClick={() => { setLateBadgeHidden(post.id, !post.lateBadgeHidden); close(); }}
          />
        )}
        {isOwn && (
          <MenuButton
            icon={Trash2}
            label={tx.raw("k32")}
            destructive
            onClick={() => {
              close();
              setConfirmDeleteOpen(true);
            }}
          />
        )}
      </>
    );
  }

  if (editing) {
    return (
      <EditPostForm
        post={post}
        topic={topic}
        onCancel={() => setEditing(false)}
        onSave={(data) => {
          editPost(post.id, data);
          setEditing(false);
        }}
      />
    );
  }

  // ป้ายรอบส่ง (ตรงเวลา/ส่งเกินกำหนด/ไม่นับ/หยุด-ลา) — คอมวางต่อท้ายแถวชื่อ·แผนก·เวลา
  // มือถือย้ายไปมุมขวาล่างแถวเดียวกับ "ตอบกลับ": ชื่อ+แผนก+เวลา+ป้ายรวมกัน ~340px
  // แต่จอมือถือเหลือที่ ~300px ล้น ส่วนแถว "ตอบกลับ" มีที่ว่างฝั่งขวาอยู่แล้ว
  // วันหยุดที่ OT อนุมัติแล้ว: ต่อท้ายป้ายตรงเวลา/สายเดิมว่า "· วัน OT" — ป้ายเดียว ไม่เพิ่มป้ายใหม่ (ผู้ใช้ขอ 19/10/2569)
  const otSuffix = postDayOt ? tx.raw("k33") : "";
  const roundBadge = post.retroFor ? (
      // ส่งย้อนหลังหลัง CEO อนุมัติ (report-retro.ts) — นับเป็นรีพอตของวันที่ลืม ไม่ใช่วันที่โพสต์
      <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-violet-50 text-violet-700 border border-violet-200">{tx.raw("k34")}{post.retroFor.day} · {ceo}{tx.raw("k35")}</span>
    ) : post.excludeFromSubmission ? (
      // Visible marker so "why is there no ตรงเวลา/สาย badge
      // here" has an obvious answer — the poster opted this one
      // out on purpose.
      <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-[var(--bg-soft)] text-[var(--ink-soft)] border border-[var(--line)]">{tx.raw("k36")}</span>
    ) : earlyFor ? (
      // ส่งล่วงหน้าก่อนวันครบกำหนดของรอบรายสัปดาห์/รายเดือน — นับเป็นตรงเวลาของวันนั้นแล้ว
      <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-[var(--accent)] text-[var(--brand-green-dark)] border border-[var(--brand-green)]/20">
        <Check className="h-2.5 w-2.5" />{tx.raw("k37")}{shortRoundLabel(earlyFor.round.label, topic.name)}{tx.raw("k38")}{earlyFor.dueLabel}
      </span>
    ) : postDayExempt && roundCandidates.length === 0 ? (
      // Same "why no badge" answer, for the other reason one can
      // be missing: the poster was off/on leave that day, so
      // this post was never obligated in the first place —
      // posted anyway, just not tracked, same as
      // excludeFromSubmission above.
      // ห้องที่ไม่มีรอบให้ส่งเลยในวันนั้น (ยังไม่ได้ตั้งเวลา / ส่งแล้ว 0/0) ไม่ต้องบอกว่า "ไม่บังคับส่ง" —
      // ไม่เคยมีอะไรให้บังคับอยู่แล้ว ป้ายนี้จะทำให้งงเปล่า ๆ (ขึ้นเฉพาะเมื่อวันนั้นห้องมีรอบที่ปกติต้องส่ง)
      postDayCutoffs.length > 0 ? (
        <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-[var(--bg-soft)] text-[var(--ink-soft)] border border-[var(--line)]">{tx.raw("k39")}</span>
      ) : null
    ) : lateCutoff && isFirstLateOfRound ? (
      <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-amber-50 text-amber-700 border border-amber-200">
        <TriangleAlert className="h-2.5 w-2.5" />
        {/* "ส่งช้า (เลยรอบ t 14:00)" read as cryptic shorthand,
            and a short/placeholder round label ("t", "00") made
            it worse — "ส่งเกินกำหนด · กำหนด 14:00" states the
            actual fact plainly, with the round's name only when
            it's long enough to actually mean something (same
            rule the room-header metadata row uses). */}{tx.raw("k40")}{shortRoundLabel(lateCutoff.label, topic.name).length > 2
          ? ` (${shortRoundLabel(lateCutoff.label, topic.name)})`
          : ""}{" "}{tx.raw("k41")}{lateCutoff.time}{otSuffix}
      </span>
    ) : graceLate ? (
      // ส่งตามหลังวันครบกำหนดของรอบรายสัปดาห์/รายเดือน (ภายในเผื่อเวลา) — ดู graceLate
      <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-amber-50 text-amber-700 border border-amber-200">
        <TriangleAlert className="h-2.5 w-2.5" />{tx.raw("k40")}{shortRoundLabel(graceLate.round.label, topic.name).length > 2
          ? ` (${shortRoundLabel(graceLate.round.label, topic.name)})`
          : ""}{" "}{tx.raw("k41")}{graceLate.dueLabel} {graceLate.round.time}{otSuffix}
      </span>
    ) : !lateCutoff && onTimeCutoff && isFirstOnTimeOfRound ? (
      // The positive counterpart to "ส่งช้า" (C10) — without it,
      // a room with a schedule only ever showed a warning badge,
      // never confirmation that a post actually met it.
      <span className="flex items-center gap-1 shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-medium bg-[var(--accent)] text-[var(--brand-green-dark)] border border-[var(--brand-green)]/20">
        <Check className="h-2.5 w-2.5" />{tx.raw("k42")}{shortRoundLabel(onTimeCutoff.label, topic.name)}{otSuffix}
      </span>
    ) : null;

  return (
    <div
      id={`report-post-${post.id}`}
      className={cn(
        // A hairline (with or without zebra tint behind it) was tried and
        // reverted for the same complaint four times running — posts vary
        // wildly in height (one line vs. a full reply thread), so a boundary
        // that isn't a closed shape never reads as "this ended, that begins"
        // while scanning fast. Asked for explicitly as "กรอบของใครของมัน...
        // แบบ thread": each post is now its own bordered, rounded card
        // (Teams/Slack-thread style) sitting on the feed's soft tinted
        // ground (see report-feed.tsx) — that's what actually gives a card a
        // surface to contrast against, which flattening the page to plain
        // white specifically removed the first time cards were tried here.
        // Padding/radius scale down on a narrow phone — the desktop sizing
        // (px-5 py-6, rounded-2xl) was applied unconditionally, so on a
        // ~360px screen a single card's own chrome ate a real slice of the
        // width before any content even started ("ใหญ่มากจนมองได้แค่นี้เอง").
        // Discord-style: tighter padding ("ไม่เอาเปลืองพื้นที่") and the post
        // under the pointer gets a clearly darker border + tint, so it's
        // obvious which post you're in without a heavier frame at rest.
        "group/post relative rounded-xl sm:rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3 sm:px-4 sm:py-3.5 shadow-sm transition-colors duration-150 hover:border-[#b8c2d0] hover:bg-[#fafbfc]",
        // @mention ถึงเรา — แถบแดงซ้าย + พื้นแดงอ่อน (เดิมเหลือง — 20/10/2569 แจ้งเตือนทุกแบบในหน้ารายงานเป็นสีแดงสีเดียว) แบบ Discord · เดิม 4px สี amber-400 บนพื้นเหลือง
        // แถมมุมโค้งของการ์ดกินหัวท้ายแถบ แทบมองไม่เห็น ("อยากได้แถบสีข้าง ๆ แบบดิสคอร์ดเข้ม ๆ")
        // มุมซ้ายโค้งน้อยลงให้แถบตรงเต็มความสูง
        mentionRed && "bg-red-50 hover:bg-red-50",
        flashTargetId === post.id && "bg-[var(--accent)] border-[var(--brand-green)]/40",
        // เปิดมาจากแจ้งเตือน/ลิงก์ — สีแดงค้างไว้ (เดิมฟ้า)จนกว่าจะเปลี่ยนห้องหรือออกจากหน้า (ตอนนี้สีเดียวกับ "แท็กถึงเรา")
        // แจ้งเตือนชี้ไปที่ความคิดเห็น — โพสต์เหลือแค่แถบแดงซ้าย (พื้นแดงอ่อนอยู่ที่ความคิดเห็นแทน ไม่ซ้อนกัน แบบ Discord)
        // 20/10/2569: กดมาจากแจ้งเตือน = แถบแดงซ้ายอย่างเดียว ข้างในขาว (หายเมื่อเปลี่ยนห้อง/ออกจากหน้า)
        // ต่างจาก @แท็กถึงเรา ที่พื้นแดงอ่อนค้างตลอด ("ข้างในขาว ... ต่างจาก mention จะอยู่ตลอด")
        highlighted && !mentionRed && "bg-white hover:bg-white",
        // Unread keeps its own accent, now as a ring around the whole card
        // (a plain border-l reads oddly once the corners are rounded).
        isUnread && "ring-2 ring-[var(--danger)]/65 ring-offset-0"
      )}
      // แถบซ้าย (แดง = เปิดมาจากแจ้งเตือน หรือแท็กถึงเรา (เดิมฟ้า/เหลือง)) ใส่เป็น inline style — ทำเป็นคลาส
      // (border-l-[5px] / rounded-l-md!) แล้วบนเครื่องจริงสีขึ้นแต่ความหนา/มุมโดนคลาสพื้นฐาน (border,
      // rounded-2xl) ที่ CSS อีกไฟล์โหลดทีหลังทับ แถบเลยบาง 1px มุมยังโค้ง — inline ชนะทุกคลาสแน่นอน
      style={
        highlighted || mentionRed
          ? {
              borderLeft: "5px solid #dc2626",
              borderTopLeftRadius: 6,
              borderBottomLeftRadius: 6,
            }
          : undefined
      }
    >
      {/* Teams-style floating hover toolbar — anchored inside this post's own
          top edge (not offset above it) so it never reads as belonging to
          the post above it. Mouse/hover only now — touch gets its own
          single quiet "⋯" below instead of this whole 4-icon row
          permanently visible on every post, which read as too prominent and
          cluttered once several posts sat close together
          ("เด่นและลกมาก" — same complaint, same fix as Openchat's own
          message-action row got). */}
      <div
        className={cn(
          // ลอยคร่อมขอบบนของการ์ด (ติดลบ) ไม่ใช่วางทับเนื้อหาข้างใน — แบบเดียวกับ
          // แถบปุ่มของแชทตัวอื่น ๆ ทำให้ไม่ต้องกันที่ว่างไว้ในแถวหัวโพสต์เลย
          // (เคยกันไว้ 120px แล้วแถวชื่อ/เวลา/ป้าย ถูกดันตกบรรทัดทุกโพสต์
          // "มันกินพื้นที่มากเลยอะ เปลืองอะ") ช่องไฟระหว่างการ์ดรับตัวแถบพอดี
          "absolute -top-4 right-3 z-10 flex items-center gap-0.5 rounded-lg border border-[var(--line)] bg-white shadow-sm p-0.5 opacity-0 pointer-events-none transition-opacity",
          "[@media(hover:hover)]:group-hover/post:opacity-100 [@media(hover:hover)]:group-hover/post:pointer-events-auto",
          "[@media(hover:none)]:!hidden",
          (reactionPickerOpen || moreOpen) && "[@media(hover:hover)]:opacity-100 [@media(hover:hover)]:pointer-events-auto"
        )}
      >
        <Popover open={reactionPickerOpen} onOpenChange={setReactionPickerOpen}>
          <PopoverTrigger
            render={
              <button className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]" aria-label={tx.raw("k43")}>
                <SmilePlus className="h-5 w-5" />
              </button>
            }
          />
          {/* flex-row explicitly — PopoverContent's own base classes default to
              flex-col, and twMerge only drops a class when the override
              actually names its replacement, so without this the row of
              emoji rendered as an unclickable-looking vertical stack instead
              ("ไม่เห็นกดได้เลยอีโมจิอะไรแบบนี้"). Same fix applied everywhere
              else this same base component is used for a horizontal row. */}
          {/* ปุ่มเดียวสำหรับทั้งอีโมจิธรรมดาและสติกเกอร์มีคะแนน แทนที่จะมี
              ไอคอนสองอันแยกกันในแถบเครื่องมือ ("ให้อยู่ในอันเดียวกันเลยสิ")
              — แถวอีโมจิ (ใครก็กดได้ ไม่มีผลคะแนน) กับแถวสติกเกอร์ (isOwner
              เท่านั้น หัก/บวกคะแนนคนโพสต์) อยู่ใน popover เดียวกัน คั่นด้วย
              เส้นบางๆ เฉพาะตอนที่แถวสติกเกอร์โผล่จริง (คนไม่มีสิทธิเห็นแค่
              แถวอีโมจิแถวเดียว เหมือนเดิมทุกอย่าง ไม่รู้ด้วยซ้ำว่ามีแถวที่สอง
              ซ่อนอยู่ — "คนมีสิทธิจะเห็น...ไม่มีสิทธิจะไม่เห็น") */}
          <PopoverContent className={cn("flex flex-col gap-1 p-1.5", stickerEditorOpen ? "w-[300px]" : "w-auto max-w-[290px]")}>
            {stickerEditorOpen ? (
              <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto">
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs font-semibold">{tx.raw("k44")}</p>
                  <button
                    type="button"
                    onClick={() => setStickerEditorOpen(false)}
                    className="h-6 w-6 flex items-center justify-center rounded hover:bg-[var(--bg-soft)] text-[var(--ink-soft)]"
                    aria-label={tx.raw("k45")}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <StickerManagerPanel
                  viewingAsUserId={viewingAsUserId}
                  compact
                  onSaved={() => setStickerEditorOpen(false)}
                />
              </div>
            ) : (
              <>
                <ReactionPicker
                  quick={visibleReactionEmojis}
                  exclude={stickerEmojis}
                  isActive={(emoji) => (post.reactions[emoji] ?? []).includes(viewingAsUserId)}
                  onPick={(emoji) => {
                    toggleReaction(post.id, emoji, viewingAsUserId);
                    bumpStickerUsage(`emoji:${emoji}`);
                    setReactionPickerOpen(false);
                  }}
                  buttonClassName="text-[24px]"
                  activeClassName="bg-[var(--accent)]"
                />
                {/* แถวสติกเกอร์มีคะแนน — แยกให้เห็นชัดจากอีโมจิธรรมดาด้านบนด้วย
                    ป้ายกำกับ + พื้นสีต่างกัน ไม่ใช่แค่มีเส้นคั่นเฉยๆ ("อยากให้
                    แสดงให้รู้ว่าอันไหนที่มีผลต่อคะแนน") คนไม่มีสิทธิ์ไม่เห็นแถวนี้
                    เลยทั้งป้ายและปุ่ม (isOwner gate เดิม) */}
                {isOwner(viewingAsUserId) && (
                  <div className="rounded-md bg-[var(--bg-soft)] p-1 -mx-0.5">
                    <p className="px-1 pb-1 text-[10px] font-semibold text-[var(--ink-soft)]">{tx.raw("k46")}</p>
                    <div className="flex flex-row flex-wrap items-center gap-0.5">
                      {sortedStickers.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            setPendingSticker(s);
                            bumpStickerUsage(`sticker:${s.id}`);
                            setReactionPickerOpen(false);
                          }}
                          className="h-10 w-10 flex items-center justify-center rounded-md text-[24px] leading-none hover:bg-white transition-transform hover:scale-110"
                          title={`${s.label} (${s.points > 0 ? `+${s.points}` : s.points})`}
                        >
                          {s.emoji}
                        </button>
                      ))}
                      {/* ช่องว่างสำหรับเพิ่ม/แก้สติกเกอร์มีคะแนน — จุดที่วงไว้ใน
                          สกรีนช็อต ("กดในพื้นๆที่วงสามารถตั้งค่าได้เลย") เปิด
                          ตัวแก้ไขแบบเต็มตัวเดียวกับปุ่มเฟือง ไม่ใช่ฟอร์มย่อ */}
                      <button
                        type="button"
                        onClick={() => setStickerEditorOpen(true)}
                        className="h-8 w-8 flex items-center justify-center rounded-md border border-dashed border-[var(--line)] text-[var(--ink-soft)] hover:bg-white"
                        aria-label={tx.raw("k47")}
                        title={tx.raw("k48")}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </PopoverContent>
        </Popover>
        <button
          onClick={() => {
            setThreadOpen(true);
            requestAnimationFrame(() => replyEditorRef.current?.focus());
          }}
          className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]"
          aria-label={tx.raw("k49")}
          title={tx.raw("k49")}
        >
          <MessageCircle className="h-5 w-5" />
        </button>
        {isOwn && (
          <button
            onClick={() => setEditing(true)}
            className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]"
            aria-label={tx.raw("k50")}
          >
            <Pencil className="h-5 w-5" />
          </button>
        )}
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger
            render={
              <button className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]" aria-label={tx.raw("k51")}>
                <MoreHorizontal className="h-5 w-5" />
              </button>
            }
          />
          <PopoverContent className="w-auto p-1 flex flex-col min-w-40">
            {postMenuItems(() => setMoreOpen(false))}
          </PopoverContent>
        </Popover>
      </div>

      {/* Touch's single quiet "⋯" — nothing shows next to a post until
          tapped, same fix as Openchat's own per-message row got (all of
          react/reply/edit/more collapsed into one tap-to-reveal menu instead
          of a permanently-visible bordered 4-icon row next to every single
          post, "เด่นและลกมาก"). Only rendered under [@media(hover:none)], so
          a mouse user never sees a redundant second trigger next to the
          hover toolbar above. */}
      <div className="absolute top-2 right-3 z-10 hidden [@media(hover:none)]:block">
        <Popover open={touchMenuOpen} onOpenChange={setTouchMenuOpen}>
          <PopoverTrigger
            render={
              <button className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--ink-faint)]" aria-label={tx.raw("k52")}>
                <MoreHorizontal className="h-4 w-4" />
              </button>
            }
          />
          <PopoverContent className={cn("flex flex-col min-w-44 p-1", stickerEditorOpen ? "w-[280px]" : "w-auto max-w-[290px]")} align="end">
            {stickerEditorOpen ? (
              <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto p-0.5">
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs font-semibold">{tx.raw("k44")}</p>
                  <button
                    type="button"
                    onClick={() => setStickerEditorOpen(false)}
                    className="h-6 w-6 flex items-center justify-center rounded hover:bg-[var(--bg-soft)] text-[var(--ink-soft)]"
                    aria-label={tx.raw("k45")}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <StickerManagerPanel
                  viewingAsUserId={viewingAsUserId}
                  compact
                  onSaved={() => setStickerEditorOpen(false)}
                />
              </div>
            ) : (
              <>
                <ReactionPicker
                  quick={visibleReactionEmojis}
                  exclude={stickerEmojis}
                  isActive={(emoji) => (post.reactions[emoji] ?? []).includes(viewingAsUserId)}
                  onPick={(emoji) => {
                    toggleReaction(post.id, emoji, viewingAsUserId);
                    bumpStickerUsage(`emoji:${emoji}`);
                    setTouchMenuOpen(false);
                  }}
                  buttonClassName="text-[24px]"
                  activeClassName="bg-[var(--accent)]"
                />
                {isOwner(viewingAsUserId) && (
                  <div className="rounded-md bg-[var(--bg-soft)] p-1 mx-0.5 mt-0.5">
                    <p className="px-1 pb-1 text-[10px] font-semibold text-[var(--ink-soft)]">{tx.raw("k46")}</p>
                    <div className="flex flex-row flex-wrap gap-0.5">
                      {sortedStickers.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            setPendingSticker(s);
                            bumpStickerUsage(`sticker:${s.id}`);
                            setTouchMenuOpen(false);
                          }}
                          className="h-8 w-8 flex items-center justify-center rounded-md text-base hover:bg-white"
                          title={`${s.label} (${s.points > 0 ? `+${s.points}` : s.points})`}
                        >
                          {s.emoji}
                        </button>
                      ))}
                      {/* กดแล้วเปิดตัวแก้ไขแบบเต็มในป็อปอัปนี้เลย เหมือนกับ
                          ปุ่มเฟือง ไม่พาไปหน้าอื่น */}
                      <button
                        type="button"
                        onClick={() => setStickerEditorOpen(true)}
                        className="h-8 w-8 flex items-center justify-center rounded-md border border-dashed border-[var(--line)] text-[var(--ink-soft)] hover:bg-white"
                        aria-label={tx.raw("k47")}
                        title={tx.raw("k48")}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
                <div className="h-px bg-[var(--line)] mx-1 my-0.5" />
                <MenuButton
                  icon={MessageCircle}
                  label={tx.raw("k49")}
                  onClick={() => {
                    setTouchMenuOpen(false);
                    setThreadOpen(true);
                    requestAnimationFrame(() => replyEditorRef.current?.focus());
                  }}
                />
                {isOwn && <MenuButton icon={Pencil} label={tx.raw("k50")} onClick={() => { setTouchMenuOpen(false); setEditing(true); }} />}
                <div className="h-px bg-[var(--line)] mx-1 my-0.5" />
                {postMenuItems(() => setTouchMenuOpen(false))}
              </>
            )}
          </PopoverContent>
        </Popover>
      </div>

      {/* Identity reads as two lines — who on top, where-and-when under it —
          instead of one row that ran name, role, time, "แก้ไขแล้ว", unread and
          the room name together and truncated whichever lost the race. The
          avatar is a rounded square, the same shape the room icons and status
          tiles use elsewhere in the module, so a person reads as a person and
          not as one more round chip in a row of round chips. */}
      <div className="flex items-start gap-2.5 sm:gap-4">
        <Avatar className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-xl after:rounded-xl">
          <AvatarImage src={author?.avatarUrl ?? undefined} alt={author?.name} />
          <AvatarFallback className="rounded-xl text-xs font-semibold bg-[var(--accent)] text-[var(--brand-green-dark)]">{author?.avatar}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          {/* กันที่ไว้เฉพาะปุ่ม "⋯" ของเครื่องสัมผัส ซึ่งโผล่อยู่ตลอดและยังวาง
              ทับมุมขวาบนอยู่ (ดู [@media(hover:none)] ด้านบน) — ส่วนแถบปุ่ม 4 อัน
              ของเครื่องที่ใช้เมาส์ ย้ายไปลอยคร่อมขอบบนการ์ดแล้ว ไม่ต้องกันที่ */}
          <div ref={setHeaderRow} className="flex items-start gap-2 pr-8 [@media(hover:hover)]:pr-0">
            {/* คอม (sm ขึ้นไป): ชื่อ · แผนก · เวลา · ป้ายตรงเวลา อยู่แถวเดียวกัน ประหยัดที่
                ("ให้แสดงต่อจากชื่อแผนกเลย") — ชื่อยาว/หน้าต่างแคบ เวลาขึ้นบรรทัดใหม่เอง (flex-wrap) ไม่ทับกัน
                มือถือ: ยังสองบรรทัดเหมือนเดิม — แถวเดียวยาว ~400px แต่จอมือถือเหลือที่ ~300px ล้นแน่ */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
              <div className="flex min-w-0 max-w-full items-center gap-1.5">
                {post.pinned && <Pin className="h-3.5 w-3.5 text-[var(--brand-green-dark)] shrink-0" />}
                <p className="text-[15px] sm:text-base font-semibold truncate">{author?.name}</p>
                {authorDept && (
                  // ฟ้า/น้ำเงิน ไม่ใช่เขียวแบรนด์ — ขอมาโดยตรง ("ขอเป็นพื้นหลัง
                  // สีฟ้าได้ไหม") และยังแยกป้าย "แผนกของคนโพสต์" ออกจากป้าย
                  // เขียว "ตรงเวลา/รอบ" ที่อยู่อีกบรรทัดด้วย
                  //
                  // leading-4 + py-0 ทำให้ป้ายสูงพอดี 16px ไม่เกินความสูงบรรทัด
                  // ของแถวที่มันอยู่ — เดิมใช้ py-0.5 แล้วป้ายสูงกว่าบรรทัด เลย
                  // ล้นลงไปชนป้ายของแถวถัดไป ("มันทับกันเห็นไหม") แก้ที่ขนาด
                  // ป้ายตรง ๆ แบบนี้ประหยัดที่กว่าไปแยกบรรทัดเพิ่ม
                  <span className="shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-semibold bg-[#dbeafe] text-[var(--chart-blue,#2563eb)]">
                    {authorDept.name}
                  </span>
                )}
                {isUnread && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)] shrink-0" aria-label={tx.raw("k53")} />
                )}
              </div>
              <p className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-[var(--ink-soft)]">
                {/* ตำแหน่งกับแผนกพูดเรื่องเดียวกันเกือบทุกครั้ง ("ผู้ดูแลบ้าน" คู่กับ
                    "ฝ่ายดูแลบ้านพัก") พอขึ้นทั้งคู่แถวนี้เลยอ่านยากโดยไม่ได้อะไรเพิ่ม —
                    ห้องไหนมีป้ายแผนกแล้วก็ไม่ต้องบอกตำแหน่งซ้ำ ส่วนห้องที่ล็อกแผนก
                    เดียว (ไม่มีป้ายแผนก) ยังเห็นตำแหน่งเหมือนเดิม ไม่เสียข้อมูลไป */}
                {!authorDept && author?.role && <span className="truncate">{author.role} ·</span>}
                {/* Teams-style absolute timestamp ("20/07 15:19") instead of a
                    relative "22 ชม. ที่แล้ว" — asked for explicitly so a
                    post's actual clock time is always readable at a glance,
                    not just a fuzzy age that keeps changing. No year in the
                    visible text (with role + a possible edit stamp right
                    next to it, the full year on both made this row overflow
                    — "มันยาวไปอะ") — still there in the `title` tooltip, and
                    formatDateTime reads fixed fields off the stored
                    timestamp (no "now" involved), so unlike TimeAgo there's
                    no server/client hydration skew to guard against here. */}
                <span title={formatDateTimeFull(post.createdAt, tx.en)}>{formatDateTimeShort(post.createdAt)}</span>
                {/* Just the word, no repeated timestamp next to the post's
                    own — same as Teams' own "Edited" — the exact edit time
                    is still one hover away via the tooltip, same as the post
                    time itself. */}
                {post.editedAt && <span title={formatDateTimeFull(post.editedAt, tx.en)}>{tx.raw("k54")}</span>}
                {/* Moved up onto this same author/time row instead of its
                    own line under the title+tags below — asked for
                    explicitly to save the vertical space a dedicated row
                    cost on every single post ("ไว้ตรงที่วงที่ชี้ได้ไหม...
                    คำนึงถึง mobile ด้วย"). Round name stays in the badge
                    (not trimmed down to just "ตรงเวลา") — asked for
                    separately so a room with more than one round doesn't
                    read as ambiguous which one this post satisfied
                    ("อยากให้บอกรอบด้วยว่าส่งของอันไหน กันงง"). Still its own
                    flex-wrap item in this row, so it drops to its own line
                    on a narrow phone rather than clipping or squeezing the
                    name/time next to it. */}
                {/* ป้ายรอบ: แถวกว้างพออยู่ตรงนี้ · แคบ (มือถือ) อยู่มุมขวาล่างข้าง "ตอบกลับ" (ดู badgeInHeader) */}
                {badgeInHeader && roundBadge}
              </p>
            </div>
            {topicBadge && (
              <button
                onClick={topicBadge.onClick}
                title={tx("k55", { p0: String(topicBadge.label) })}
                className="shrink-0 truncate max-w-[200px] rounded-full bg-[var(--bg-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-soft)] hover:text-[var(--brand-green-dark)] hover:bg-[var(--accent)] transition-colors"
              >
                {topicBadge.label}
              </button>
            )}
          </div>
          {/* renderRichBulletText, not raw {post.title} — an Openchat-style
              post has no sections, so its whole message (bold/links/
              mentions the composer wrote as marker text) lives entirely in
              `title`. Rendering it raw meant none of that ever actually
              rendered: a pasted URL stayed plain unlinked text with no
              break-all, which is exactly what overflowed the card on a long
              unbroken link ("มันล้นการ์ด") — this is the one and only place
              a flat Openchat post's body gets shown, so it's also the only
              place that formatting could ever have applied. */}
          <p className="text-[14.5px] sm:text-[16px] font-semibold mt-2 leading-snug break-words">{renderRichBulletText(post.title)}</p>
          {postTags.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap mt-1.5">
              {postTags.map((t) => (
                <ReportTagChip key={t.id} tag={t} />
              ))}
            </div>
          )}
        </div>
      </div>

      {visibleSections.length > 0 && (
        <div className="space-y-3 pl-[46px] sm:pl-14 mt-2.5">
          {visibleSections.map((s) => (
            <div key={s.id}>
              {s.heading && <p className="text-sm sm:text-base font-semibold mb-1">{s.heading}</p>}
              {s.bullets.length > 0 && renderSectionBullets(s.bullets, (bulletIndex) => toggleChecklistItem(s.id, bulletIndex))}
            </div>
          ))}
        </div>
      )}

      {isLong && (
        <button
          onClick={() => setShowFull((v) => !v)}
          className="pl-[46px] sm:pl-14 mt-1.5 text-xs font-medium text-[var(--brand-green-dark)] hover:underline"
        >
          {showFull ? tx.raw("k56") : tx.raw("k57")}
        </button>
      )}

      {post.images.some((i) => i.sticker) && (
        <div className="pl-[46px] sm:pl-14 mt-2 flex flex-wrap gap-1">
          {post.images.filter((i) => i.sticker).map((i) => (
            <StickerImage key={i.id} url={i.url ?? ""} name={i.name} />
          ))}
        </div>
      )}
      {post.images.length > 0 && !post.images.every((i) => i.sticker) && (
        <div className="pl-[46px] sm:pl-14 mt-3.5">
          <PostImageCollage
            images={post.images.slice(0, MAX_VISIBLE_IMAGES)}
            remaining={Math.max(0, post.images.length - MAX_VISIBLE_IMAGES)}
            onOpen={setLightboxIndex}
            priority={priorityImages}
          />
        </div>
      )}

      {lightboxIndex !== null && (
        <ReportImageLightbox
          images={post.images}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onEditImage={topic.commentsDisabled ? undefined : (file) => { revealReplyAttachment(); void handleReplyFiles([file]); }}
          imageMeta={() => ({ authorId: post.authorId, at: post.createdAt })}
        />
      )}

      {/* One shared row for both kinds of chip instead of two stacked rows
          ("แถบสติกเกอให้มันเป็นแถบเดียวกันเลยสิ มันเปลืองพื้นที่") — plain
          reactions (👍❤️🎉…, anyone can click, no score) come first, then
          scored stickers (😡⚠️👏⭐, view-only here — see their own comment
          below) right after in the same flex-wrap line. Visible to everyone
          who can see the post, CEO and regular employee alike: seeing that a
          sticker was given is not the same privilege as being the one
          allowed to hand one out (that's the picker button above, isOwner-
          gated) — same split Kanban's own task card already uses. */}
      {(activeReactions.length > 0 || post.stickerReactions.length > 0) && (
        <div className="pl-[46px] sm:pl-14 flex items-center gap-1.5 pt-3 flex-wrap">
          {activeReactions.map(({ emoji, users }) => {
            const active = users.includes(viewingAsUserId);
            return (
              // Split in two — the body opens "who reacted" (see the dialog
              // below), a separate "+" reacts with this same emoji in one tap
              // instead of making that go through the picker above too
              // ("กดสติกเกอแบบที่คนแรกส่งทำยังไง...คิดว่ามันยากไป"). Only shown
              // once (when the viewer hasn't reacted yet) — already-active
              // pills don't need it, the green fill already says "you're in",
              // and removing your own goes through "ยกเลิก" in that same
              // dialog. Both halves stay ≥28px tall for a comfortable touch
              // target on mobile, not just desktop hover.
              <div
                key={emoji}
                className={cn(
                  // หน้าตาเดียวกับป้ายรีแอคชันของแชท (REACTION_CHIP_CLASS) — ตัวป้ายแบ่งสองซีก จึงย้าย padding ไปไว้ที่ปุ่มข้างใน
                  REACTION_CHIP_CLASS,
                  "items-stretch gap-0 overflow-hidden px-0",
                  active ? "bg-[var(--accent)] text-[var(--brand-green-dark)] ring-1 ring-[var(--brand-green)]/40" : "bg-[var(--bg-soft)] text-[var(--ink-soft)] ring-1 ring-[var(--line)]"
                )}
              >
                <button
                  onClick={() => setReactionListEmoji(emoji)}
                  className={cn("flex h-8 items-center gap-1 px-2", !active && "hover:bg-[var(--bg-soft)]")}
                >
                  <span className="text-[20px] leading-none">{emoji}</span>
                  {users.length > 1 && <span className="tabular-nums">{users.length}</span>}
                </button>
                {!active && (
                  <button
                    onClick={() => toggleReaction(post.id, emoji, viewingAsUserId)}
                    aria-label={tx("k58", { p0: String(emoji) })}
                    className="flex items-center px-1 border-l border-[var(--line)] hover:bg-[var(--accent)] hover:text-[var(--brand-green-dark)] transition-colors"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          {/* Scored stickers a lead handed the author — tallied by stickerId
              instead of one chip per event, so 3x 😡 on one post reads as
              "😡 3" instead of three separate pills. CEO can click straight
              from here to undo the most recent one of that kind ("กด
              ยกเลิกตรงนี้ได้ด้วยสิ" — not just from the room summary tab);
              everyone else just sees it, same as before. */}
          {Object.entries(
            post.stickerReactions.reduce<Record<string, number>>((acc, r) => {
              acc[r.stickerId] = (acc[r.stickerId] ?? 0) + 1;
              return acc;
            }, {})
          ).map(([stickerId, count]) => {
            const sticker = stickers.find((s) => s.id === stickerId);
            if (!sticker) return null;
            const canUndo = isOwner(viewingAsUserId);
            // Undoes whichever one of this stickerId was given most recently —
            // there's no way to tell which specific instance a click "means"
            // when several of the same sticker sit stacked in one chip, and
            // the most recent is the one most likely to be the mistake being
            // undone right after giving it.
            const latest = post.stickerReactions
              .filter((r) => r.stickerId === stickerId)
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
            // ให้ใครบ้าง — เลือกคนได้แล้ว (ไม่ใช่เจ้าของโพสต์เสมอไป) ต้องบอกบนป้ายเลย ไม่ใช่แค่ตอนชี้เมาส์
            // (มือถือชี้ไม่ได้) ⇒ 1–2 คนโชว์ชื่อ · มากกว่านั้น "ชื่อแรก +N" · ชื่อเต็มอยู่ใน title
            const recipientNames = [
              ...new Set(
                post.stickerReactions
                  .filter((r) => r.stickerId === stickerId)
                  .map((r) => getUser(r.targetUserId ?? post.authorId)?.name ?? tx.raw("k59"))
              ),
            ];
            const recipients = recipientNames.join(", ");
            const recipientShort =
              recipientNames.length <= 2 ? recipients : `${recipientNames[0]} +${recipientNames.length - 1}`;
            return (
              <span
                key={stickerId}
                title={
                  canUndo
                    ? tx("k60", { p0: String(sticker.label), p1: String(sticker.points > 0 ? `+${sticker.points}` : sticker.points), p2: String(recipients) })
                    : tx("k61", { p0: String(sticker.label), p1: String(sticker.points > 0 ? `+${sticker.points}` : sticker.points), p2: String(recipients) })
                }
                className={cn(
                  REACTION_CHIP_CLASS,
                  "tabular-nums bg-[var(--bg-soft)] text-[var(--ink-soft)] ring-1 ring-[var(--line)]",
                  canUndo && "hover:bg-red-50 cursor-pointer group/sticker"
                )}
                onClick={
                  canUndo && latest
                    ? () =>
                        setStickerUndo({
                          sticker,
                          name: getUser(latest.targetUserId ?? post.authorId)?.name ?? tx.raw("k59"),
                          run: () => removeStickerReaction(post.id, latest.id, viewingAsUserId),
                        })
                    : undefined
                }
              >
                <span className="text-[20px] leading-none">{sticker.emoji}</span>
                <span className="max-w-[14rem] truncate text-[12px] text-[var(--ink)]">{recipientShort}</span>
                {/* กี่คะแนนต่อคน (ผู้ใช้ 15/12/2569 "เอาเล็กๆให้เห็นให้รู้พอ") — สติกเกอร์ 0 แต้มไม่ต้องขึ้น */}
                {sticker.points !== 0 && (
                  <span
                    data-testid="sticker-points"
                    className={cn("text-[11px] font-bold", sticker.points < 0 ? "text-[var(--chart-red)]" : "text-[var(--brand-green-dark)]")}
                  >
                    {sticker.points > 0 ? `+${sticker.points}` : `−${Math.abs(sticker.points)}`}
                  </span>
                )}
                {count > recipientNames.length && <span className="text-[var(--ink-soft)]">×{count}</span>}
                {canUndo && <X className="h-3 w-3 text-[var(--ink-faint)] group-hover/sticker:text-[var(--chart-red)]" />}
              </span>
            );
          })}
        </div>
      )}

      {/* เกรดที่ AI เสนอ — เฉพาะคนที่ให้สติกเกอร์คะแนนได้ (isOwner) */}
      {isOwner(viewingAsUserId) && <AiGradeNote postId={post.id} createdAt={post.createdAt} editedAt={post.editedAt} />}

      {/* Discord-style "who reacted" popup — opened by clicking a reaction
          pill above. A tab per emoji the post actually has (skips straight
          to the one clicked), the reactor list under it, and — only when the
          viewer is one of them — a "ยกเลิก" button up top next to the close X
          to remove their own reaction right from here, instead of the plain
          toggle-on-click this replaced. */}
      <Dialog open={reactionListEmoji !== null} onOpenChange={(open) => !open && setReactionListEmoji(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">{tx.raw("k62")}{viewerInReactionList && reactionListEmoji !== null && (
                <button
                  onClick={() => {
                    toggleReaction(post.id, reactionListEmoji, viewingAsUserId);
                    setReactionListEmoji(null);
                  }}
                  className="text-xs font-medium text-[var(--chart-red)] hover:underline"
                >{tx.raw("k63")}</button>
              )}
            </DialogTitle>
          </DialogHeader>
          {activeReactions.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {activeReactions.map(({ emoji, users }) => (
                <button
                  key={emoji}
                  onClick={() => setReactionListEmoji(emoji)}
                  className={cn(
                    "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs border transition-colors",
                    emoji === reactionListEmoji
                      ? "bg-[var(--accent)] border-[var(--brand-green)]/40 text-[var(--brand-green-dark)]"
                      : "border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]"
                  )}
                >
                  <span>{emoji}</span>
                  <span className="tabular-nums">{users.length}</span>
                </button>
              ))}
            </div>
          )}
          <div className="space-y-1 max-h-72 overflow-y-auto">
            {reactionListUsers.map((userId) => {
              const u = getUser(userId);
              return (
                <div key={userId} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5">
                  <Avatar className="h-8 w-8 shrink-0">
                    <AvatarImage src={u?.avatarUrl ?? undefined} alt={u?.name} />
                    <AvatarFallback className="text-xs bg-[var(--accent)] text-[var(--brand-green-dark)]">{u?.avatar}</AvatarFallback>
                  </Avatar>
                  <span className="text-sm font-medium truncate">{u?.name ?? userId}</span>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Existing replies stay visible inline (Teams shows them straight
          under the post, same as it always has) — only the *compose box*
          for adding a new one hides behind "ตอบกลับในเธรด" below, matching
          where Teams' own link sits (after the last reply, not in place of
          them). Getting this backwards (hiding replies too) was the first
          pass at this — a real Teams screenshot showing replies rendered
          in full caught it.

          The divider+link row itself always renders now, even on a post
          with zero comments — a real Teams screenshot showed "Reply in
          thread" under every single post, quiet ones included, not just
          ones already talked about. Previously gated on having a reply (or
          an open composer) already, on the idea that the hover toolbar's 💬
          icon was affordance enough on a quiet post — asked for explicitly
          after that read as *missing* the invite to reply, not as
          intentionally quiet. */}
      <div className="space-y-3 pt-3 mt-3 border-t border-[var(--line)]">
          {/* Collapsed shows just the single latest reply, not the full
              recent-N or the zero-reply Teams summary link tried before —
              asked for explicitly ("ให้แสดงแค่คอมเม้นล่าสุดพอ") after a real
              thread of 16 replies made even "who replied" alone still read
              as too little context to be useful. The "N การตอบกลับ" line
              only shows (as a "view all" link) once there's more than the
              one already on screen. Once expanded, the thread hangs off the
              same vertical line + indent as before (the "these belong to
              the post above" cue every thread UI uses), with a collapse
              link at the bottom so closing a long thread doesn't mean
              scrolling back up past everything just read. */}
          {post.replies.length > 0 && (
            <div className="ml-1 border-l border-[var(--line)] pl-3 sm:pl-4">
              {!repliesExpanded ? (
                <>
                  {(post.replies.length > 1 || newRepliesOnMine > 0) && (
                    <button
                      onClick={() => {
                        setRepliesExpanded(true);
                        markRepliesSeen();
                      }}
                      className={cn(
                        "mb-1.5 flex cursor-pointer items-center gap-1.5 text-left text-xs font-medium hover:underline",
                        newRepliesOnMine > 0 ? "text-[var(--chart-red)]" : "text-[#4752c4] hover:text-[#5865f2]"
                      )}
                      data-testid={newRepliesOnMine > 0 ? "new-replies-on-mine" : undefined}
                    >
                      <span>{replySummary}</span>
                      {newRepliesOnMine > 0 && (
                        <span className="shrink-0 rounded-full bg-[var(--chart-red)] px-1.5 py-px text-[10px] font-bold leading-4 text-white">{tx.raw("k64")}{newRepliesOnMine}
                        </span>
                      )}
                    </button>
                  )}
                  <ReportReply
                    reply={post.replies[post.replies.length - 1]!}
                    allReplies={post.replies}
                    postQuote={{ id: post.id, authorId: post.authorId, body: post.title }}
                    flashed={flashTargetId === post.replies[post.replies.length - 1]!.id}
                    isOwn={post.replies[post.replies.length - 1]!.authorId === viewingAsUserId}
                    viewerId={viewingAsUserId}
                    onOpenLightbox={openReplyLightbox}
                    onReplyTo={startReplyTo}
                    onJumpToQuote={jumpToQuote}
                    onCopyLink={() => copyLink(post.replies[post.replies.length - 1]!.id)}
                    onOpenAsTask={() => void taskOpener.openAsTask(post, post.replies[post.replies.length - 1]!)}
                    onOpenTaskCard={onOpenTask}
                    onOpenWorkOrder={workOrderOpener.canOpen ? () => workOrderOpener.open(post, post.replies[post.replies.length - 1]!) : undefined}
                    onToggleReaction={(emoji) =>
                      toggleReplyReaction(post.id, post.replies[post.replies.length - 1]!.id, emoji, viewingAsUserId)
                    }
                    mentionCandidates={replyMentionCandidates}
                    onEdit={(body) =>
                      editReplyAction(post.id, post.replies[post.replies.length - 1]!.id, {
                        body,
                        images: post.replies[post.replies.length - 1]!.images,
                      })
                    }
                    onDelete={() => setDeleteReplyTarget(post.replies[post.replies.length - 1]!.id)}
                  />
                </>
              ) : (
                <>
                  <p className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-soft)]">
                    {post.replies.length}{tx.raw("k65")}</p>
                  <div className="space-y-2.5">
                    {post.replies.map((r) => (
                      <Fragment key={r.id}>
                        {r.id === newBeforeReplyId && (
                          <div data-unread-marker>
                            <NewMessagesDivider />
                          </div>
                        )}
                        <ReportReply
                          reply={r}
                          allReplies={post.replies}
                          postQuote={{ id: post.id, authorId: post.authorId, body: post.title }}
                          flashed={flashTargetId === r.id}
                          targeted={highlightReplyId === r.id}
                          isOwn={r.authorId === viewingAsUserId}
                          viewerId={viewingAsUserId}
                          onOpenLightbox={openReplyLightbox}
                          onReplyTo={startReplyTo}
                          onJumpToQuote={jumpToQuote}
                          onCopyLink={() => copyLink(r.id)}
                          onOpenAsTask={() => void taskOpener.openAsTask(post, r)}
                          onOpenTaskCard={onOpenTask}
                          onOpenWorkOrder={workOrderOpener.canOpen ? () => workOrderOpener.open(post, r) : undefined}
                          onToggleReaction={(emoji) => toggleReplyReaction(post.id, r.id, emoji, viewingAsUserId)}
                          mentionCandidates={replyMentionCandidates}
                          onEdit={(body) => editReplyAction(post.id, r.id, { body, images: r.images })}
                          onDelete={() => setDeleteReplyTarget(r.id)}
                        />
                      </Fragment>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      setRepliesExpanded(false);
                      markRepliesSeen(); // กางอ่านแล้ว — พับกลับไม่แดงอีก
                    }}
                    className="mt-2 text-[11px] font-medium text-[var(--brand-green-dark)] hover:underline"
                  >{tx.raw("k66")}</button>
                </>
              )}
            </div>
          )}

          {/* ปิดคอมเมนต์ (Phase 6) — existing replies above stay visible (read-only history), just no way to add a new one. */}
          {topic.commentsDisabled ? (
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                <Lock className="h-3 w-3 shrink-0" />{tx.raw("k67")}</p>
              {roundBadge && !badgeInHeader && <span className="flex min-w-0">{roundBadge}</span>}
            </div>
          ) : !threadOpen ? (
            /* Teams-style — the link sits after the last reply (or alone,
               with none yet), not up by the reactions row, and is the only
               thing standing between a quiet post and a compose box for
               every single one of them. */
            <div className="flex items-center justify-between gap-2">
            <button
              onClick={() => {
                setThreadOpen(true);
                requestAnimationFrame(() => replyEditorRef.current?.focus());
              }}
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--brand-green-dark)] hover:underline"
            >
              <MessageCircle className="h-3.5 w-3.5" />{tx.raw("k49")}</button>
            {roundBadge && !badgeInHeader && <span className="flex min-w-0">{roundBadge}</span>}
            </div>
          ) : (
          <>
            {roundBadge && !badgeInHeader && <div className="flex justify-end">{roundBadge}</div>}
            {replyingTo && (
              <div className="flex items-start gap-2 pl-2.5 pr-2 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border-l-4 border-red-500">
                <Quote className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">
                    {quoteKind === "quote" ? tx.raw("k68") : tx.raw("k69")}
                  </p>
                  <p className="text-xs truncate">
                    <span className="font-medium text-[var(--ink)]">{getUser(replyingTo.authorId)?.name}</span>
                    {replyingTo.body && (
                      <span className="text-[var(--ink-soft)]">
                        : {mentionMarkersToPlainText(replyingTo.body.split("\n")[0] ?? "").slice(0, 60)}
                      </span>
                    )}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setReplyingTo(null);
                    setQuoteKind(null);
                  }}
                  aria-label={tx.raw("k70")}
                  className="shrink-0 h-5 w-5 flex items-center justify-center rounded-full hover:bg-white/70"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {(replyImages.length > 0 || replyUploading) && (
              <div className={cn("flex flex-wrap items-center gap-2 p-1", replyAttachFlash && "attach-flash")}>
                {replyImages.map((img) => (
                  <div key={img.id} className="relative h-16 w-16 rounded-md overflow-hidden border border-[var(--line)]">
                    <ReportMediaThumb media={img} fileChipVariant="icon" className="h-full w-full object-cover" />
                    <button
                      onClick={() => setReplyImages((prev) => prev.filter((i) => i.id !== img.id))}
                      className="absolute top-0 right-0 h-4 w-4 flex items-center justify-center bg-black/60 text-white rounded-bl-md"
                      aria-label={tx("k71", { p0: String(img.name) })}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
                <span className="text-xs text-[var(--ink-soft)]">
                  {replyUploading ? tx.raw("k72") : tx("k73", { p0: String(replyImages.length) })}
                </span>
              </div>
            )}

            <div
              // ลากไฟล์มาวางที่ช่องตอบกลับได้ (วางรูปด้วย Ctrl+V มีอยู่แล้ว — handleReplyImagePaste)
              {...dropZoneProps((files) => void handleReplyFiles(files))}
              className={cn(
                "flex items-center gap-1 border bg-white pl-1 pr-1 py-1 focus-within:border-[var(--brand-green)]/50 transition-colors",
                // Collapsed at rest ("[avatar] [input] 📎 ➤") stays a plain
                // capsule, but expanding it to also fit bold/italic/
                // underline/link/highlight inline (see below) left no room
                // for the text itself on a narrow phone — the input got
                // squeezed down to a handful of px and its placeholder
                // wrapped one character per line. flex-wrap plus a real
                // min-width on the input (below) lets the toolbar spill onto
                // its own second line there instead of stealing the input's
                // width; rounded-2xl (not rounded-full) is what actually
                // looks right once this row can be two lines tall.
                // มีข้อความค้างอยู่ก็นับว่ากาง — ไม่งั้นพอแตะออก กล่องหลายบรรทัดกลับไปเป็นแคปซูล (rounded-full)
                // ขอบโค้งเป็นวงรีตัดมุมข้อความ
                replyExpanded || replyColorPickerOpen ? "flex-wrap rounded-2xl" : "rounded-full"
              )}
              style={replyHighlight ? { borderColor: replyHighlight } : { borderColor: "var(--line)" }}
            >
              {/* แบบ Discord ทุกขนาดจอ: [+][😊] ช่องพิมพ์ [➤] — ตอนพิมพ์ ข้อความเต็มบรรทัดแรก ปุ่มทั้งหมดลงแถวเดียว
                  ด้านล่าง (เดิมบนคอมปุ่ม 8 ปุ่มเป็นคอลัมน์ทางขวา บีบข้อความเหลือสองในสาม — "กิน space เยอะเกินไป") */}
              <div
                ref={(el) => {
                  replyEditorRef.current = el;
                  // Uncontrolled like the composer's editor — only seed it once;
                  // afterwards submitReply() clears the DOM directly.
                  if (el && el.innerHTML === "" && replyText !== "") el.innerHTML = bulletsTextToHtml(replyText);
                }}
                contentEditable
                // globals.css ซ่อนเมนูล่าง + แถบ "เขียนรายงาน..." ระหว่างที่ช่องนี้ถูกโฟกัสบนมือถือ
                data-reply-editor
                role="textbox"
                aria-label={tx.raw("k74")}
                aria-multiline="true"
                suppressContentEditableWarning
                data-placeholder={tx.raw("m1")}
                onInput={(e) => {
                  setReplyText(htmlEditorToBulletsText(e.currentTarget));
                  syncReplyMentionMenu(e.currentTarget);
                }}
                onKeyUp={(e) => syncReplyMentionMenu(e.currentTarget)}
                onFocus={() => setReplyFocused(true)}
                onBlur={() => {
                  setReplyFocused(false);
                  setReplyMentionMenu(null);
                }}
                onPaste={handleReplyImagePaste}
                // สูงสุด ~7 บรรทัดแล้วเลื่อนในช่อง — คอมเมนต์ยาว ๆ ไม่ดันหน้าจนมองไม่เห็นโพสต์ที่กำลังตอบ
                className={cn(
                  "flex-1 min-w-[100px] max-h-40 overflow-y-auto overflow-x-hidden break-words overscroll-contain bg-transparent text-sm outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-[var(--ink-soft)]",
                  // iPhone ซูมหน้าเข้าเองเมื่อแตะช่องพิมพ์ที่ตัวอักษรเล็กกว่า 16px — หน้าล้นขอบขวา ปุ่มส่งหลุดจอ
                  // ⇒ จอสัมผัสใช้ 16px พอดี จะไม่ซูม
                  "[@media(pointer:coarse)]:text-base",
                  // จอสัมผัสตอนพิมพ์: ข้อความขึ้นบรรทัดแรกเต็มกว้าง ปุ่ม + 😊 ➤ ลงไปบรรทัดล่าง
                  replyExpanded && "basis-full px-1.5 order-[-3]"
                )}
                onKeyDown={(e) => {
                  if (replyMentionMenu) {
                    const matches = replyMentionMatches(replyMentionMenu.query);
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setReplyMentionMenu({ ...replyMentionMenu, index: matches.length === 0 ? 0 : (replyMentionMenu.index + 1) % matches.length });
                      return;
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setReplyMentionMenu({ ...replyMentionMenu, index: matches.length === 0 ? 0 : (replyMentionMenu.index - 1 + matches.length) % matches.length });
                      return;
                    }
                    if (e.key === "Enter" || e.key === "Tab") {
                      e.preventDefault();
                      const picked = matches[replyMentionMenu.index];
                      if (picked) insertReplyMention(picked);
                      else setReplyMentionMenu(null);
                      return;
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setReplyMentionMenu(null);
                      return;
                    }
                  }
                  // Ctrl+E (Mac: ⌘E) = เปิดตารางอิโมจิ — ดูตำแหน่งปุ่ม (e.code) แป้นไทยก็ใช้ได้
                  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyE") {
                    e.preventDefault();
                    saveReplySelection();
                    setReplyEmojiOpen(true);
                    return;
                  }
                  if (e.key === "Enter" && !e.shiftKey && !isCoarsePointer()) {
                    e.preventDefault();
                    if (!replyUploading) submitReply();
                  }
                }}
              />
              {replyMentionMenu &&
                (() => {
                  const matches = replyMentionMatches(replyMentionMenu.query);
                  const spaceBelow = replyMentionMenu.containerBottom - replyMentionMenu.rect.bottom - 8;
                  const spaceAbove = replyMentionMenu.rect.top - replyMentionMenu.containerTop - 8;
                  const openAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
                  const maxHeight = Math.max(120, Math.min(224, openAbove ? spaceAbove : spaceBelow));
                  return (
                    <div
                      style={{
                        position: "fixed",
                        ...mentionMenuHorizontal(replyMentionMenu.rect.left),
                        maxHeight,
                        ...(openAbove
                          ? { bottom: window.innerHeight - replyMentionMenu.rect.top + 4 }
                          : { top: replyMentionMenu.rect.bottom + 4 }),
                      }}
                      data-keep-keyboard
                      onMouseDown={(e) => e.preventDefault()}
                      className="z-50 rounded-lg border border-[var(--line)] bg-white shadow-lg py-1 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
                    >
                      {matches.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-[var(--ink-soft)]">{tx.raw("k75")}{replyMentionMenu.query}&quot;</p>
                      ) : (
                        matches.map((item, i) => {
                          const Icon = item.type === "user" ? User : item.type === "everyone" ? Users : item.type === "role" ? Crown : Building2;
                          return (
                            <button
                              key={`${item.type}-${item.id}`}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => insertReplyMention(item)}
                              className={cn(
                                "w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-sm",
                                i === replyMentionMenu.index ? "bg-[var(--bg-soft)]" : "hover:bg-[var(--bg-soft)]"
                              )}
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)]" />
                              <span className="truncate flex-1">{item.label}</span>
                              {item.sublabel && <span className="text-[11px] text-[var(--ink-soft)] shrink-0">{item.sublabel}</span>}
                            </button>
                          );
                        })
                      )}
                    </div>
                  );
                })()}
              {/* Collapsed at rest — [avatar] [input] 📎 ➤ — the formatting
                  toolbar only earns its space once you're actually typing. */}
              {(replyFocused || replyColorPickerOpen) && (
                <>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => execReplyFormat("bold")}
                    aria-label={tx.raw("k76")}
                    title={tx.raw("k76")}
                    className={REPLY_FORMAT_BTN}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => execReplyFormat("italic")}
                    aria-label={tx.raw("k77")}
                    title={tx.raw("k77")}
                    className={REPLY_FORMAT_BTN}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => execReplyFormat("underline")}
                    aria-label={tx.raw("k78")}
                    title={tx.raw("k78")}
                    className={REPLY_FORMAT_BTN}
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => execReplyFormat("strikeThrough")}
                    aria-label={tx.raw("k79")}
                    title={tx.raw("k79")}
                    className={REPLY_FORMAT_BTN}
                  >
                    <Strikethrough className="h-3.5 w-3.5" />
                  </button>
                  <TextColorButtons
                    buttonClassName={REPLY_FORMAT_BTN}
                    iconClassName="h-3.5 w-3.5"
                    onColor={(hex) => colorizeReply("c", hex)}
                    onHighlight={(hex) => colorizeReply("h", hex)}
                  />
                  <LinkInsertPopover
                    onInsert={insertReplyLink}
                    className={REPLY_FORMAT_BTN}
                  />
                </>
              )}
              <input
                ref={replyFileInputRef}
                type="file"
                accept={REPORT_ATTACHMENT_ACCEPT}
                multiple
                className="hidden"
                onChange={(e) => handleReplyFiles(e.target.files)}
              />
              <input
                ref={replyPhotoInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => handleReplyFiles(e.target.files)}
              />
              <input
                ref={replyCameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => handleReplyFiles(e.target.files)}
              />
              {/* มือถือเท่านั้น — คอมยังมีปุ่มรูป/ไฟล์แยกเหมือนเดิม (เมาส์ไม่มีปัญหาแตะพลาด) */}
              <Popover open={replyAttachMenuOpen} onOpenChange={setReplyAttachMenuOpen}>
                <PopoverTrigger
                  render={
                    <button
                      onMouseDown={(e) => e.preventDefault()}
                      disabled={replyUploading || replyImages.length >= maxImages}
                      aria-label={tx.raw("k80")}
                      className="order-[-2] flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-soft)] text-[var(--ink)] hover:brightness-95 disabled:opacity-40 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
                    >
                      {replyUploading ? <ImagePlus className="h-4.5 w-4.5 animate-pulse" /> : <Plus className="h-4.5 w-4.5 [@media(pointer:coarse)]:h-5 [@media(pointer:coarse)]:w-5" />}
                    </button>
                  }
                />
                <PopoverContent side="top" align="start" className="w-72 max-w-[calc(100vw-1.5rem)] p-2 flex flex-col gap-1.5">
                  {(
                    [
                      { ref: replyPhotoInputRef, Icon: ImagePlus, label: tx.raw("k81"), hint: tx.raw("k82"), main: true, touchOnly: false },
                      // คอมส่วนใหญ่ไม่มีกล้องหลัง — capture ถูกเมินแล้วเปิดหน้าต่างเลือกไฟล์เฉย ๆ ⇒ ซ่อนบนคอม
                      { ref: replyCameraInputRef, Icon: Camera, label: tx.raw("k83"), hint: tx.raw("k84"), main: false, touchOnly: true },
                      { ref: replyFileInputRef, Icon: Paperclip, label: tx.raw("k85"), hint: "PDF, Word, Excel", main: false, touchOnly: false },
                    ] as const
                  ).map(({ ref, Icon, label, hint, main, touchOnly }) => (
                    <button
                      key={label}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setReplyAttachMenuOpen(false);
                        ref.current?.click();
                      }}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border px-3 text-left hover:bg-[var(--bg-soft)] active:bg-[var(--bg-soft)]",
                        main ? "border-[var(--brand-green)] py-3.5" : "border-[var(--line)] py-2.5",
                        touchOnly && "hidden [@media(pointer:coarse)]:flex"
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-soft)]">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{label}</span>
                        <span className="block text-xs text-[var(--ink-soft)]">{hint}</span>
                      </span>
                    </button>
                  ))}
                </PopoverContent>
              </Popover>
              <Popover open={replyEmojiOpen} onOpenChange={setReplyEmojiOpen}>
                <PopoverTrigger
                  render={
                    <button
                      // ไม่ดึงโฟกัส/เคอร์เซอร์ออกจากช่องพิมพ์ตอนกด
                      onMouseDown={(e) => {
                        e.preventDefault();
                        saveReplySelection();
                      }}
                      aria-label={tx.raw("k86")}
                      title={tx.raw("k86")}
                      className={cn(
                        REPLY_FORMAT_BTN.replace(" [@media(pointer:coarse)]:hidden", ""),
                        REPLY_TOUCH_BTN,
                        "order-[-1]"
                      )}
                    >
                      <Smile className="h-4 w-4 [@media(pointer:coarse)]:h-5 [@media(pointer:coarse)]:w-5" />
                    </button>
                  }
                />
                <PopoverContent className="w-auto max-w-[calc(100vw-1.5rem)] p-2" side="top" align="end" finalFocus={replyEditorRef}>
                  <EmojiStickerPicker onPickEmoji={insertReplyEmoji} onPickSticker={sendReplySticker} />
                </PopoverContent>
              </Popover>
              {(replyFocused || replyColorPickerOpen || replyHighlight) && (
                <Popover open={replyColorPickerOpen} onOpenChange={setReplyColorPickerOpen}>
                  <PopoverTrigger
                    render={
                      <button
                        onMouseDown={(e) => e.preventDefault()}
                        aria-label={tx.raw("k87")}
                        className="h-7 w-7 shrink-0 flex items-center justify-center rounded-full hover:bg-[var(--bg-soft)] [@media(pointer:coarse)]:hidden"
                        style={{ color: replyHighlight ?? "var(--ink-soft)" }}
                      >
                        <Palette className="h-4 w-4" />
                      </button>
                    }
                  />
                  <PopoverContent className="w-auto p-1.5 flex flex-row items-center gap-1">
                    <button
                      onClick={() => {
                        setReplyHighlight(undefined);
                        setReplyColorPickerOpen(false);
                      }}
                      aria-label={tx.raw("k88")}
                      className="h-6 w-6 rounded-full border border-[var(--line)] flex items-center justify-center text-[var(--ink-soft)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                    {topicColors.map((c) => (
                      <button
                        key={c}
                        onClick={() => {
                          setReplyHighlight(c);
                          setReplyColorPickerOpen(false);
                        }}
                        aria-label={tx("k89", { p0: String(c) })}
                        className="h-6 w-6 rounded-full flex items-center justify-center"
                        style={{ backgroundColor: c }}
                      >
                        {replyHighlight === c && <Check className="h-3 w-3 text-white" />}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
              )}
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={submitReply}
                disabled={replyUploading || (!replyText.trim() && replyImages.length === 0)}
                aria-label={tx.raw("k90")}
                className={cn(
                  "h-7 w-7 shrink-0 flex items-center justify-center rounded-full bg-[var(--brand-green)] text-[var(--ink)] disabled:bg-[var(--bg-soft)] disabled:text-[var(--ink-soft)] transition-colors",
                  // ปุ่มส่งอยู่ขวาสุดคนเดียว (จอสัมผัสใหญ่ 44px) — + กับอีโมจิอยู่ซ้าย (แบบ Discord) ไม่ติดกันแล้ว
                  // ("กดปุ่มส่งต้องระวัง โดนคลิปแนบไฟล์ ... เอาแบบ discord กดง่ายปุ่มใหญ่")
                  "[@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11",
                  replyExpanded && "ml-auto"
                )}
              >
                <Send className="h-3.5 w-3.5 [@media(pointer:coarse)]:h-5 [@media(pointer:coarse)]:w-5" />
              </button>
            </div>
          </>
          )}
        </div>

        {replyLightbox && (
          <ReportImageLightbox
            images={replyLightbox.images}
            index={replyLightbox.index}
            onIndexChange={(index) => setReplyLightbox((cur) => (cur ? { ...cur, index } : cur))}
            onClose={() => setReplyLightbox(null)}
            onEditImage={topic.commentsDisabled ? undefined : (file) => { revealReplyAttachment(); void handleReplyFiles([file]); }}
            imageMeta={() => ({ authorId: replyLightbox.authorId, at: replyLightbox.createdAt })}
          />
        )}

      <StickerUndoDialog target={stickerUndo} onClose={() => setStickerUndo(null)} />

      <StickerConfirmDialog
        open={!!pendingSticker}
        onOpenChange={(open) => !open && setPendingSticker(null)}
        sticker={pendingSticker}
        recipientName={stickerTargets.length === 1 ? stickerTargets[0]!.name : (author?.name ?? tx.raw("k91"))}
        taskTitle={post.title}
        itemLabel="โพสต์"
        targets={stickerTargets}
        pickPeople={{
          defaultIds:
            post.authorId === viewingAsUserId || stickerTargets.every((t) => t.id !== post.authorId) ? [] : [post.authorId],
        }}
        onConfirm={confirmPostSticker}
      />

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx.raw("k92")}</AlertDialogTitle>
            <AlertDialogDescription>{tx.raw("k93")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx.raw("k63")}</AlertDialogCancel>
            <AlertDialogAction className="bg-[var(--chart-red)] hover:bg-red-700 text-white" onClick={() => removePost(post.id)}>{tx.raw("k32")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteReplyTarget} onOpenChange={(open) => !open && setDeleteReplyTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx.raw("k94")}</AlertDialogTitle>
            <AlertDialogDescription>{tx.raw("k95")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx.raw("k63")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={() => {
                if (deleteReplyTarget) deleteReplyAction(post.id, deleteReplyTarget);
                setDeleteReplyTarget(null);
              }}
            >{tx.raw("k96")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="sm:max-w-[30rem]" showCloseButton={false}>
          <DialogClose render={<Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" />}>
            <X />
            <span className="sr-only">Close</span>
          </DialogClose>
          <DialogHeader>
            <DialogTitle>{tx.raw("k24")}</DialogTitle>
            <DialogDescription>{tx.raw("k97")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={`https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(postUrl())}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2.5 text-sm font-medium hover:bg-[var(--bg-soft)] transition-colors"
            >
              LINE
            </a>
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(postUrl())}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2.5 text-sm font-medium hover:bg-[var(--bg-soft)] transition-colors"
            >
              Facebook
            </a>
            <a
              href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(postUrl())}&text=${encodeURIComponent(post.title || tx.raw("k17"))}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2.5 text-sm font-medium hover:bg-[var(--bg-soft)] transition-colors"
            >
              X (Twitter)
            </a>
            <button
              onClick={() => copyLink()}
              className="flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2.5 text-sm font-medium hover:bg-[var(--bg-soft)] transition-colors"
            >
              <Copy className="h-4 w-4" />{tx.raw("k98")}</button>
          </div>
        </DialogContent>
      </Dialog>

      {taskOpener.dialog}
    </div>
  );
}

/** A single post's attached images, laid out by count (C8/V4) instead of a
 * flat fixed-height grid: 1 = one big block, 2 = even pair, 3+ = a large
 * lead image (2fr) beside a stacked column (1fr) with a "+N" overlay on the
 * last thumbnail once there are more than fit. */
function PostImageCollage({
  images,
  remaining,
  onOpen,
  priority,
}: {
  images: ReportPostImage[];
  remaining: number;
  onOpen: (index: number) => void;
  priority?: boolean;
}) {
  if (images.length === 1) {
    // กรอบนี้เป็นของทุกชนิด — การ์ดไฟล์ใน PostImageThumb ตอนเป็นชิ้นเดียว (fitToImage)
    // ถอดขอบตัวเองออก ไม่งั้นจะเป็นขอบซ้อนขอบ
    return (
      // max-w กันไม่ให้แนบไฟล์/รูปแค่ชิ้นเดียวยืดเต็มความกว้างการ์ดโพสต์ —
      // เดิมไม่มีเพดานเลยตอนโพสต์กว้าง (จอ desktop) ทำให้ทั้งการ์ดไฟล์ (กล่อง
      // ว่างเปล่าใหญ่โต) และรูปถ่ายเดี่ยวยืดยาวเกินจำเป็นทั้งที่กดเข้าไปดู
      // เต็มจอได้อยู่แล้วใน lightbox ("อยากให้แสดงเล็กๆพอ")
      <div className="max-w-[280px] rounded-lg border border-[var(--line)] overflow-hidden">
        <PostImageThumb img={images[0]!} onClick={() => onOpen(0)} className="w-full" fitToImage priority={priority} />
      </div>
    );
  }
  // 2+ images — a compact tiled grid (2 columns for exactly 2, 3 columns
  // wrapping to more rows beyond that), same shape Discord's own attachment
  // gallery uses ("อยากให้แอปเราจัดกริดรูปแบบนี้" — a reference screenshot of
  // a real Discord channel's multi-image posts). Cropped to a uniform square
  // cell on purpose this time: the earlier fitToImage version (no crop at
  // all) kept every photo full quality but let a handful of images push a
  // post absurdly tall; a uniform grid trades a moderate, consistent crop
  // for staying compact and scannable — same trade every chat app's
  // multi-photo grid makes. Each thumbnail still opens full-size, uncropped,
  // in the lightbox on click.
  const cols = images.length === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    // max-w-md caps how big each cell can get — with nothing capping it the
    // grid stretched to the post card's full width, so on a wide desktop
    // screen each cell ballooned to ~380px ("การ์ดไม่ต้องเอาใหญ่ขนาดนี้ก็ได้
    // นะ") even though the same grid looked fine at mobile width. No border
    // on the cells any more either — against a light/white-background photo
    // (a scanned document, a receipt) the border read as an odd extra frame
    // around the crop ("ยังมีขอบเวลาภาพขาวๆ"); the gap between cells already
    // separates them, same as Discord's own borderless grid.
    <div className={cn("grid gap-1.5 max-w-md", cols)}>
      {images.map((img, i) => {
        const isLast = i === images.length - 1;
        return (
          <div key={img.id} className="relative aspect-square rounded-lg overflow-hidden">
            <PostImageThumb img={img} onClick={() => onOpen(i)} className="h-full w-full" priority={priority} />
            {isLast && remaining > 0 && (
              <span className="absolute inset-0 bg-black/50 text-white text-sm font-semibold flex items-center justify-center pointer-events-none">
                +{remaining}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** object-cover by default (grid cells — always a hard crop, no letterbox
 * gap, same as Discord's own multi-image grid: "ของดิสครอบรูปยาวเหมือนกัน
 * แต่ไม่มีขอบเลย" — a previous "wide image → object-contain on a gray
 * backdrop" fallback here was meant for the single fitToImage hero, but was
 * also firing inside the grid and leaving a big blank bar above/below any
 * wide screenshot instead of just cropping it like every other cell). */
function PostImageThumb({
  img,
  onClick,
  className,
  fitToImage,
  priority,
}: {
  img: ReportPostImage;
  priority?: boolean;
  onClick: () => void;
  className?: string;
  /** For the single-image case only — sizes the box to the image's own
   * aspect ratio so it fills the full card width with no cropping and no
   * dead space, instead of a fixed box that would either crop or letterbox. */
  fitToImage?: boolean;
}) {
  const tx = useReportFeedTx();
  const thumbs = useFeedThumbs();
  // ปิดสวิตช์ = ไม่มีจอแรกในหน้า ได้ null เหมือนเดิม
  const [ratio, setRatio] = useState<number | null>(() => (thumbs && fitToImage ? firstScreenRatio(feedImageSrc(img.url, thumbs)) : null));
  const [failedThumb, setFailedThumb] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  // เอกสาร (pdf/word/excel/…) ไม่มีภาพให้ครอป — ตอนก่อนแก้จะหลุดมาที่
  // <img src="…file.pdf"> เฉยๆ ด้านล่าง กลายเป็นไอคอนภาพพังเต็มความกว้าง
  // ("แนบไฟล์แล้วมันเป็นแบบนี้ละแสดงไม่สวยเลย") server สร้างภาพหน้าแรกจริง
  // ให้ตอนอัปโหลด (thumbUrl — ดู generate-doc-thumbnail.ts) แล้วก็เอามาโชว์
  // เหมือนรูปถ่ายเลย พร้อม badge มุมบอกชนิดไฟล์กันสับสนว่าเป็นรูปจริง — ไม่มี
  // thumbUrl (แปลงไม่สำเร็จ/ยังไม่ติดตั้ง soffice บนเซิร์ฟเวอร์/ไฟล์ที่ดูเป็น
  // ภาพไม่ได้จริงเช่น zip) ค่อย fallback เป็นการ์ดไอคอน (ReportFileChip)
  const isDoc = attachmentKind(img.mime) === "doc";
  const docThumb = isDoc ? docThumbSrc(img) : undefined;
  if (isDoc && (!docThumb || docThumb === failedThumb)) {
    return (
      <button
        onClick={onClick}
        className={cn("block hover:opacity-90 transition-opacity", className)}
        aria-label={tx("k99", { p0: String(img.name) })}
      >
        {/* ReportFileChip ตรง ๆ — ถึงตรงนี้คือไม่มีรูปแล้ว ไม่ต้องลองขอรูปซ้ำ
            ใช้ "full" ในกริดด้วย ("ไม่แสดงชื่อหากอัปพร้อมกัน 2 ไฟล์") ช่องแคบสุดยังกว้างพอ */}
        <ReportFileChip media={img} variant="full" className={cn("w-full", fitToImage ? "border-0" : "h-full")} />
      </button>
    );
  }

  return (
    <button
      onClick={onClick}
      className={cn(
        "relative block hover:opacity-90 transition-opacity",
        // A tall portrait screenshot (very common for this feed) or a wide
        // banner-style image both used to be able to fill up to 380px tall —
        // dominated the post next to plain text ("รูปตอนแนบในโพสใหญ่มาก").
        // Capped down close to PostImageCollage's own 190/280px multi-image
        // cap above — still a little roomier since it's the only photo in
        // the post, not competing with a grid of others.
        fitToImage && !broken && "max-h-[200px] sm:max-h-[280px]",
        // ระหว่างรอรูปหน้าแรก (อาจกำลังสร้างอยู่) กันแถบชื่อไฟล์ไม่ให้ยุบหาย
        isDoc && !ratio && "min-h-[120px]",
        // หน้าเอกสารพื้นขาวกลืนกับการ์ดโพสต์ — กริดไม่มีกรอบให้ (ชิ้นเดียวมีกรอบจาก PostImageCollage)
        isDoc && !fitToImage && "overflow-hidden rounded-lg border border-[var(--line)]",
        className
      )}
      // จองที่ไว้ตั้งแต่รูปยังไม่มา (4:3 = ชนเพดาน 200px บนมือถือ เท่ากับรูปแนวตั้ง/จัตุรัส/4:3 ตอนโหลดเสร็จ) —
      // เดิมสูง 0 แล้วค่อยกางตอนรูปมา ดันโพสต์ที่อ่านอยู่กระโดด (CLS) · รูปเสีย = ไม่จอง เหมือนเดิม
      style={fitToImage && !broken ? { aspectRatio: ratio ?? 4 / 3, height: "auto" } : undefined}
      aria-label={tx("k100", { p0: String(img.name) })}
    >
      {img.mime?.startsWith("video/") ? (
        <div className="relative h-full w-full">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            src={img.url ?? img.dataUrl}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              if (fitToImage) setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight);
            }}
            className="h-full w-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
            <Play className="h-10 w-10 text-white drop-shadow" fill="white" />
          </span>
        </div>
      ) : (
        <div className="relative h-full w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={isDoc ? docThumb : (feedImageSrc(img.url, thumbs) ?? img.dataUrl)}
            alt={img.name}
            // Only fetch once it's near the viewport — without this every
            // image of every post in the feed downloaded at once on open,
            // starving the ones actually on screen ("รูปโหลดมาแสดงช้าจัง").
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            decoding="async"
            onLoad={(e) => {
              if (fitToImage) setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight);
            }}
            onError={isDoc ? () => setFailedThumb(docThumb ?? null) : () => setBroken(true)}
            className="h-full w-full object-cover"
          />
          {isDoc && <DocNameBar name={img.name} mime={img.mime} />}
        </div>
      )}
    </button>
  );
}

function MenuButton({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Pin;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm w-full text-left hover:bg-[var(--bg-soft)]",
        destructive && "text-[var(--chart-red)] hover:bg-[var(--chart-red)]/10"
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {label}
    </button>
  );
}

function EditPostForm({
  post,
  topic,
  onCancel,
  onSave,
}: {
  post: ReportPost;
  topic: ReportTopic;
  onCancel: () => void;
  onSave: (data: { title: string; sections: ReturnType<typeof buildSections>; images: ReportPostImage[]; tagIds: string[]; excludeFromSubmission?: boolean }) => void;
}) {
  const tx = useReportFeedTx();
  const maxImages = useAttachmentSettingsStore((s) => s.settings.maxImagesPerReportPost);
  const [title, setTitle] = useState(post.title);
  const [sections, setSections] = useState<DraftSection[]>(
    post.sections.length > 0
      ? post.sections.map((s) => ({ ...s, bulletsText: s.bullets.join("\n") }))
      : [newSection()]
  );
  const [images, setImages] = useState<ReportPostImage[]>(post.images);
  const [tagIds, setTagIds] = useState<string[]>(post.tagIds);
  // "ไม่นับเป็นการส่ง daily" was only ever settable once, in the composer at
  // creation — there was no way to fix a wrong pick afterward short of
  // deleting and reposting. Editable here now too, so a post that was
  // ticked by mistake (a real, on-time post that ended up counted as a
  // missed "ขาดส่ง" report) can be corrected without losing the post itself.
  const [excludeFromSubmission, setExcludeFromSubmission] = useState(post.excludeFromSubmission ?? false);
  const [busy, setBusy] = useState(false);

  const postDayCutoffs = cutoffsOnDay(topic, localDateStr(new Date(post.createdAt)));
  const minImagesRequired = minImagesNow({ cutoffs: cutoffsOnDay(topic, localDateStr(new Date())) });
  const missingRequiredImage = photoCount(images) < minImagesRequired;
  // แก้โพสต์ต้องผ่านรูปแบบของรอบเหมือนตอนโพสต์ — ไม่งั้นโพสต์ให้ผ่านก่อนแล้วค่อยลบหัวข้อทีหลังได้ (ผู้ใช้ 12/11/2569)
  // ตรวจเฉพาะโพสต์ที่นับเป็นรีพอตของรอบที่ตั้งหัวข้อไว้ · โพสต์เก่าที่ติ๊ก "ไม่ใช่รีพอต" ไว้แล้วยังแก้ได้เหมือนเดิม
  const formatRound = post.roundId && !post.retroFor ? (effectiveRoundsOf(topic).find((r) => r.id === post.roundId) ?? null) : null;
  const formatTopics = formatRound?.requiredTopics ?? [];
  const roundFormatLocked = formatTopics.length > 0 && !post.excludeFromSubmission;
  const formatNeedsColor = formatRound?.requireStatusColor !== false;
  const formatCheck = checkReportFormat([title, ...sections.flatMap((s) => [s.heading, s.bulletsText])].join("\n"), formatTopics, formatNeedsColor);
  const formatBlocked = roundFormatLocked && !excludeFromSubmission && !formatCheck.ok;
  function insertFormatTopics() {
    const existing = sections.map((s) => [s.heading, s.bulletsText].filter((x) => x.trim()).join("\n")).filter(Boolean).join("\n").trim();
    const template = formatTemplate(formatCheck.missing, formatNeedsColor);
    setSections([{ ...newSection(), bulletsText: existing ? `${existing}\n${template}` : template }]);
  }

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;
    const available = Math.max(0, maxImages - images.length);
    if (files.length > available) {
      toast.error(tx("k101", { p0: String(maxImages), p1: String(files.length - available) }));
    }
    setBusy(true);
    const next: ReportPostImage[] = [];
    try {
      for (const file of files.slice(0, available)) {
        const media = await uploadReportMedia(file);
        next.push({ id: `img-${uuid()}`, url: media.url, name: media.name, mime: media.mime, size: media.size, thumbUrl: media.thumbUrl ?? undefined });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx.raw("k11"));
    } finally {
      // Keep whatever uploaded successfully before the failure — no reason
      // to throw away images that already finished just because a later one broke.
      if (next.length > 0) setImages((prev) => [...prev, ...next]);
      setBusy(false);
    }
  }

  function handleSave() {
    if (!title.trim() || missingRequiredImage || formatBlocked) return;
    onSave({
      title: title.trim(),
      sections: buildSections(sections),
      images,
      tagIds,
      excludeFromSubmission,
    });
  }

  return (
    <div className="rounded-2xl border border-[var(--brand-green)]/40 bg-white p-4 space-y-3 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-[var(--brand-green-dark)]">{tx.raw("k102")}</p>
        <button onClick={onCancel} className="text-[var(--ink-soft)] hover:text-[var(--ink)]" aria-label={tx.raw("k103")}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <ReportPostFields
        topicId={topic.id}
        title={title}
        onTitleChange={setTitle}
        sections={sections}
        onSectionsChange={setSections}
        images={images}
        onImagesChange={setImages}
        tagIds={tagIds}
        onTagIdsChange={setTagIds}
        minImages={minImagesRequired}
        busy={busy}
        onFilesSelected={handleFiles}
      />
      {formatBlocked && (
        <div data-testid="edit-format-check" className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--chart-red)]/50 bg-[var(--chart-red)]/5 px-3 py-2">
          <p className="text-xs text-[var(--chart-red)]">{errorText(formatProblem(formatCheck))}{tx.raw("k104")}{formatRound?.label}{tx.raw("k105")}</p>
          {formatCheck.missing.length > 0 && (
            <button type="button" onClick={insertFormatTopics} className="rounded-full border border-[var(--line)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--bg-soft)]">{tx.raw("k106")}</button>
          )}
        </div>
      )}
      {postDayCutoffs.length > 0 && !roundFormatLocked && (
        <div className="w-fit">
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--ink-soft)] cursor-pointer">
            <Checkbox
              checked={excludeFromSubmission}
              onCheckedChange={(v) => setExcludeFromSubmission(v === true)}
              className="h-3.5 w-3.5"
            />{tx.raw("k107")}</label>
          {excludeFromSubmission && (
            <p className="mt-1 pl-5 text-[10.5px] text-[var(--chart-red)]">{tx.raw("k108")}</p>
          )}
        </div>
      )}
      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={onCancel}>{tx.raw("k63")}</Button>
        <Button size="sm" disabled={!title.trim() || missingRequiredImage || busy || formatBlocked} onClick={handleSave}>{tx.raw("k109")}</Button>
      </div>
    </div>
  );
}

function buildSections(sections: DraftSection[]) {
  return sections
    .map((s) => ({
      id: s.id,
      heading: s.heading.trim(),
      bullets: bulletsFromText(s.bulletsText),
    }))
    .filter((s) => s.heading || s.bullets.length > 0);
}

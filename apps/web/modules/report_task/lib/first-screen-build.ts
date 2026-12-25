import { withDirectory } from "@/modules/report_task/lib/directory";
import { canManageReportTopics } from "@/modules/report_task/lib/permissions";
import { resolveRoomId, visibleReportRooms } from "@/modules/report_task/lib/room-view";
import { clampSections, LONG_POST_BULLET_THRESHOLD } from "@/modules/report_task/lib/clamp-sections";
import { mergedReportRoomFrequency, topicReportFrequency } from "@/modules/report_task/lib/report-frequency";
import { answeredAfter, unreadSnapshot } from "@/modules/report_task/lib/report-unread";
import { isOpenchatTopic, normalizeReportFeedSlice, type ReportPost } from "@/modules/report_task/store/report-feed-store";
import type { GrantableSection } from "@/modules/report_task/store/settings-access-store";
import type { Department, User } from "@/modules/report_task/types";
import type { FirstScreen, FirstScreenPost } from "./first-screen-types";

const BEFORE = 4;
const AFTER = 5;
const MAX_IMAGES = 6;

const timeOf = (iso: string) => {
  const parts = new Intl.DateTimeFormat("th-TH-u-ca-gregory", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", hour: "numeric", minute: "2-digit" }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}/${get("month")} ${get("hour")}:${get("minute")}`;
};

export interface FirstScreenInput {
  data: unknown;
  topicId: string;
  /** ลิงก์เปล่า: topicId คือคำใบ้จากคุกกี้ */
  bare?: boolean;
  userId: string;
  users: User[];
  departments: Department[];
  sessionOwnerId: string | null;
  grants: Record<string, GrantableSection[]>;
}

/** ฟังก์ชันล้วน (ไม่แตะ store) — คนนี้ไม่เห็นห้องที่ขอ หรือเป็นห้องแบบที่ยังไม่รองรับ = null */
export function buildFirstScreen({ data, topicId, bare, userId, users, departments, sessionOwnerId, grants }: FirstScreenInput): FirstScreen | null {
  if (!data || typeof data !== "object") return null;
  return withDirectory({ users, departments, sessionOwnerId }, () => {
    const feed = normalizeReportFeedSlice(data as Parameters<typeof normalizeReportFeedSlice>[0]);
    const rooms = visibleReportRooms(feed.topics, userId, canManageReportTopics(userId, grants));
    const wanted = bare ? resolveRoomId(topicId, rooms) : topicId;
    const room = rooms.find((t) => t.id === wanted);
    // หน้าจอจะพาไปห้องอื่นหรือใช้ฟีดอีกแบบ = ไม่วาดล่วงหน้า
    if (!room || room.isCategory || isOpenchatTopic(room)) return null;
    const merge = mergedReportRoomFrequency(room);
    const sources = new Set(merge ? rooms.filter((t) => t.id !== room.id && topicReportFrequency(t) === merge).map((t) => t.id) : []);
    const posts = feed.posts
      .filter((p) => p.topicId === room.id || sources.has(p.topicId))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (posts.length === 0) return null;

    const own = posts.filter((p) => p.topicId === room.id);
    const first = unreadSnapshot(own, userId).first;
    const marker = first && !answeredAfter(own, first, userId) ? first : null;
    // เส้น NEW อยู่กลางเธรด — จอจริงกางเธรดด้วย วาดล่วงหน้าให้ตรงไม่ได้
    if (marker?.replyId) return null;
    const at = marker ? posts.findIndex((p) => p.id === marker.postId) : posts.length;

    const replyView = (r: ReportPost["replies"][number] | undefined): FirstScreenPost["lastReply"] => {
      if (!r) return undefined;
      const author = users.find((u) => u.id === r.authorId);
      return { authorName: author?.name ?? "", authorInitials: author?.avatar ?? "", authorAvatarUrl: author?.avatarUrl ?? undefined, time: timeOf(r.createdAt), body: r.body };
    };
    const view = (p: ReportPost): FirstScreenPost => {
      const author = users.find((u) => u.id === p.authorId);
      const topic = feed.topics.find((t) => t.id === p.topicId) ?? room;
      const showDept = !topic.visibility?.departmentIds || topic.visibility.departmentIds.length !== 1;
      const long = p.sections.reduce((n, s) => n + s.bullets.length, 0) > LONG_POST_BULLET_THRESHOLD;
      const images = p.images.filter((i) => !i.sticker);
      return {
        id: p.id,
        authorName: author?.name ?? "",
        authorInitials: author?.avatar ?? "",
        authorAvatarUrl: author?.avatarUrl ?? undefined,
        departmentName: showDept && author?.departmentId ? departments.find((d) => d.id === author.departmentId)?.name : undefined,
        role: author?.role,
        time: timeOf(p.createdAt),
        pinned: !!p.pinned,
        unread: p.unreadFor.includes(userId),
        title: p.title ?? "",
        sections: long ? clampSections(p.sections) : p.sections,
        long,
        images: images.slice(0, MAX_IMAGES).map((i) => ({ id: i.id, url: i.url, mime: i.mime, name: i.name })),
        imagesMore: Math.max(0, images.length - MAX_IMAGES),
        replyCount: p.replies.length,
        replyNames: [...new Set(p.replies.flatMap((r) => users.find((u) => u.id === r.authorId)?.name || []))],
        reacted: Object.values(p.reactions ?? {}).some((by) => by.length > 0) || (p.stickerReactions?.length ?? 0) > 0,
        lastReply: replyView(p.replies.at(-1)),
      };
    };

    const before = posts.slice(Math.max(0, at - BEFORE), at);
    const after = posts.slice(at, at + AFTER);
    // ไฟล์/วิดีโอ และรูปในคำตอบล่าสุด วาดล่วงหน้าให้ขนาดตรงไม่ได้ (รูปหน้าแรกเอกสารมาทีหลังจะกลายเป็น LCP ใหม่) — ใช้โครงรอเดิม
    const hard = (p: ReportPost) => p.images.some((i) => !i.sticker && i.mime && !i.mime.startsWith("image/")) || (p.replies.at(-1)?.images?.length ?? 0) > 0;
    if ([...before, ...after].some(hard)) return null;
    return {
      ...(bare ? { rooms: rooms.filter((t) => !t.isCategory).map((t) => t.name) } : {}),
      before: before.map(view),
      after: after.map(view),
    };
  });
}

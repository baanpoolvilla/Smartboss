import { canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import type { ReportTopic } from "@/modules/report_task/store/report-feed-store";

/**
 * ห้องรายงานที่คนนี้เห็นในแถบข้าง — ใช้ร่วมกันทั้งหน้าจอ (report-feed) และจอแรกที่เซิร์ฟเวอร์วาด
 * (lib/server/first-screen.ts) ห้ามเขียนกติกาชุดที่สอง · อ่านรายชื่อ/แผนกผ่าน lib/directory
 * (เซิร์ฟเวอร์ต้องครอบด้วย withDirectory)
 */
export function visibleReportRooms(topics: ReportTopic[], userId: string, canManageTopics: boolean): ReportTopic[] {
  // Archived (Phase 6) is documented to "drop out of the sidebar tree" —
  // true for everyone except a room manager, who still needs to find an
  // archived room in order to un-archive it (its own "..." menu, reached
  // via room-settings-sheet). Everyone else only ever saw it as a dimmed,
  // still-clickable duplicate with no working way to open it.
  const bySelfVisibility = topics.filter(
    (t) => (canManageTopics || !t.archived) && (canManageTopics || canSeeReportTopic(t.visibility, userId))
  );
  // A pure category (isCategory) never has visibility rules of its own —
  // it's just an organizing header, so it always passes the filter above
  // even when every one of its children got filtered out individually
  // (each scoped to a different department/person). Left in as-is, that
  // reads as a dead header with nothing under it and no way to expand it
  // ("มีตัวหัวข้อไม่มีลูก") — drop a category here once it has no visible
  // children left, same way it'd never have been shown with zero children
  // to begin with. A non-category parent (still directly postable on its
  // own) is untouched even if all its children happen to be hidden.
  //
  // A room manager (canManageTopics) is the exception — a dead, childless
  // category is exactly the kind of thing they need to FIND in order to
  // clean it up (delete it, or give it a child again), so hiding it from
  // them defeats the point of letting them see every room in the first
  // place. Everyone else still never sees a header with nothing under it.
  return bySelfVisibility.filter((t) => canManageTopics || !t.isCategory || bySelfVisibility.some((c) => c.parentId === t.id));
}

import { isAwaitingReview } from "@/modules/report_task/lib/personal-task";
import { canReviewTaskRecord, canSeeReportTopic } from "@/modules/report_task/lib/permissions";
import { aboutMeCountInPost } from "@/modules/report_task/lib/report-feed-activity";
import { unreadTaskAssignmentCounts, unreadTaskAttachmentCounts, unreadTaskCommentCounts } from "@/modules/report_task/lib/task-comment-activity";
import type { AppNotification } from "@/modules/report_task/store/notification-store";
import type { ReportPost, ReportTopic } from "@/modules/report_task/store/report-feed-store";
import type { TaskReviewSettings } from "@/modules/report_task/store/task-review-settings-store";
import type { Task } from "@/modules/report_task/types";

/**
 * Badge counts on the home tiles. The browser fallback (app-tile-review-badge.tsx) and the server
 * (app/api/report-task/home-badge) use this same formula, so the server's number is exactly what the browser used to compute.
 * Reads permissions through directory.ts: the server wraps the call in withDirectory(...) to pass that company's employees and departments.
 */

/**
 * all = every task (company without the projects module) · board = tasks outside projects · projects = project tasks only.
 * Same split as the two sidebar badges (TaskReviewNavBadge / ProjectNavBadge), so the tiles never count a task twice.
 */
export type TaskTileScope = "all" | "board" | "projects";

/** "Projects and tasks" tile: tasks awaiting my review + unread comments/attachments/assignments on tasks */
export function countTaskTileBadge(
  tasks: Task[],
  notifications: AppNotification[],
  viewingAsUserId: string,
  reviewSettings: TaskReviewSettings | null,
  scope: TaskTileScope = "all"
): number {
  const projectIds = new Set(tasks.filter((t) => t.project).map((t) => t.id));
  const include = (id: string) => scope === "all" || projectIds.has(id) === (scope === "projects");
  const reviewCount = tasks.filter(
    (t) => include(t.id) && isAwaitingReview(t) && canReviewTaskRecord(t, viewingAsUserId, reviewSettings ?? undefined)
  ).length;

  let unreadActivityCount = 0;
  for (const counts of [
    unreadTaskCommentCounts(notifications, viewingAsUserId),
    unreadTaskAttachmentCounts(notifications, viewingAsUserId),
    unreadTaskAssignmentCounts(notifications, viewingAsUserId),
  ]) {
    for (const [taskId, n] of counts) if (include(taskId)) unreadActivityCount += n;
  }
  return reviewCount + unreadActivityCount;
}

/** Chat & Report tile: unread report activity about me (@mentions / replies on my posts) in rooms I can see that are not muted */
export function countReportTileBadge(
  reportFeed: { topics?: ReportTopic[]; posts?: ReportPost[] } | null,
  viewingAsUserId: string
): number {
  const topics = reportFeed?.topics ?? [];
  const posts = reportFeed?.posts ?? [];
  const topicById = new Map(topics.map((t) => [t.id, t]));
  const activeTopics = new Map<string, boolean>(
    topics.map((t) => [
      t.id,
      canSeeReportTopic(t.visibility, viewingAsUserId) && (t.notifyPreference?.[viewingAsUserId] ?? "all") !== "off",
    ])
  );
  return posts.reduce(
    (sum, post) => (activeTopics.get(post.topicId) ? sum + aboutMeCountInPost(post, viewingAsUserId, topicById.get(post.topicId)) : sum),
    0
  );
}

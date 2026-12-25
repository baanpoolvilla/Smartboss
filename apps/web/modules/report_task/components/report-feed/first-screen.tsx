"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useLocale } from "next-intl";
import { MessageSquare } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { useReportFeedTx } from "@/lib/area-tx/report-feed";
import { useFeedThumbs } from "@/modules/report_task/components/report-feed/feed-thumbs";
import { NewMessagesDivider } from "@/modules/report_task/components/report-feed/report-new-divider";
import { feedImageSrc } from "@/modules/report_task/lib/feed-image";
import { attachmentKind } from "@/modules/report_task/lib/report-attachment-kind";
import { renderRichBulletText, renderSectionBullets } from "@/modules/report_task/lib/report-feed-rich-text";
import type { FirstScreen, FirstScreenPost } from "@/modules/report_task/lib/first-screen-types";
import { cn } from "@/modules/report_task/lib/utils";

/**
 * จอแรกที่มากับ HTML (FEED_FIRST_SCREEN=1) — อ่านอย่างเดียว ไม่แตะ store ใด ๆ
 * ขนาดตัวหนังสือและกรอบรูปต้องเท่า report-card.tsx (ของจริงใหญ่กว่า = เบราว์เซอร์นับว่าจอแรกเพิ่งมา)
 */
export function FirstScreenView({ screen }: { screen: FirstScreen }) {
  const en = useLocale() === "en";
  return (
    <div className="flex h-full min-h-0" data-testid="first-screen" aria-busy="true">
      {screen.rooms && (
        // มือถือเข้าลิงก์เปล่า: หน้าจอจริงเปิดรายการห้องทับเต็มจอ (เหนือแถบล่าง 68px)
        <div className="fixed inset-x-0 top-0 bottom-[68px] z-20 overflow-hidden bg-white lg:hidden" aria-hidden>
          <p className="border-b border-[var(--line)]/60 px-4 py-3 font-semibold">{en ? "Rooms" : "หัวข้อ"}</p>
          {screen.rooms.map((name, i) => (
            <p key={i} className="truncate px-4 py-2.5 text-sm"># {name}</p>
          ))}
        </div>
      )}
      <div className="hidden lg:block w-[280px] shrink-0 border-r border-[var(--line)] bg-[color-mix(in_srgb,var(--bg-soft)_55%,var(--mix-paper,white))]" aria-hidden />
      <div className="flex flex-1 min-w-0 flex-col bg-white">
        {/* ไม่มีเส้น NEW = ชิดล่าง · มีเส้น = เส้นอยู่ห่างขอบบน 60px (useOpenAtUnread) หรือชิดล่างถ้าของใหม่ไม่เต็มจอ */}
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-[var(--bg-soft)] pb-3">
          <div className={cn("flex flex-col justify-end gap-3 overflow-hidden px-2 sm:px-3", screen.after.length > 0 ? "min-h-[48px] flex-[1_1_0]" : "min-h-0 flex-1")}>
            {screen.before.map((p, i) => (
              <Card key={p.id} post={p} eager={screen.after.length === 0 && i >= screen.before.length - 2} />
            ))}
          </div>
          {screen.after.length > 0 && (
            <div className="flex shrink-0 flex-col gap-3 px-2 pt-3 sm:px-3">
              <NewMessagesDivider />
              {screen.after.map((p, i) => (
                <Card key={p.id} post={p} eager={i < 2} />
              ))}
            </div>
          )}
        </div>
        <div className="h-[72px] shrink-0 border-t border-[var(--line)] bg-white" aria-hidden />
      </div>
    </div>
  );
}

function Card({ post, eager }: { post: FirstScreenPost; eager: boolean }) {
  const en = useLocale() === "en";
  const tx = useReportFeedTx();
  const shown = post.replyNames.slice(0, 2);
  const extra = post.replyNames.length - shown.length;
  const who = extra > 0 ? tx("k6", { p0: shown.join(", "), p1: String(extra) }) : shown.join(tx.raw("k7"));
  return (
    <div className={cn("shrink-0 rounded-xl sm:rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-3 sm:px-4 sm:py-3.5 shadow-sm", post.unread && "ring-2 ring-[var(--danger)]/65 ring-offset-0")}>
      <div className="flex items-start gap-2.5 sm:gap-4">
        <Avatar className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-xl after:rounded-xl">
          <AvatarImage src={post.authorAvatarUrl} alt={post.authorName} />
          <AvatarFallback className="rounded-xl text-xs font-semibold bg-[var(--accent)] text-[var(--brand-green-dark)]">{post.authorInitials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2 pr-8 [@media(hover:hover)]:pr-0">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
              <div className="flex min-w-0 max-w-full items-center gap-1.5">
                <p className="text-[15px] sm:text-base font-semibold truncate">{post.authorName}</p>
                {post.departmentName && <span className="shrink-0 rounded-full px-1.5 py-0 text-[10px] leading-4 font-semibold bg-[#dbeafe] text-[var(--chart-blue,#2563eb)]">{post.departmentName}</span>}
                {post.unread && <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)] shrink-0" />}
              </div>
              <p className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-[var(--ink-soft)]">
                {!post.departmentName && post.role && <span className="truncate">{post.role} ·</span>}
                <span>{post.time}</span>
              </p>
            </div>
          </div>
          <p className="text-[14.5px] sm:text-[16px] font-semibold mt-2 leading-snug break-words">{renderRichBulletText(post.title)}</p>
        </div>
      </div>
      {post.sections.length > 0 && (
        <div className="space-y-3 pl-[46px] sm:pl-14 mt-2.5">
          {post.sections.map((s) => (
            <div key={s.id}>
              {s.heading && <p className="text-sm sm:text-base font-semibold mb-1">{s.heading}</p>}
              {s.bullets.length > 0 && renderSectionBullets(s.bullets)}
            </div>
          ))}
        </div>
      )}
      {post.images.length > 0 && (
        <div className="pl-[46px] sm:pl-14 mt-3.5">
          {post.images.length === 1 ? (
            <div className="max-w-[280px] rounded-lg border border-[var(--line)] overflow-hidden">
              <Picture image={post.images[0]!} eager={eager} className="w-full" natural />
            </div>
          ) : (
            <div className={cn("grid gap-1.5 max-w-md", post.images.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
              {post.images.map((image) => (
                <Picture key={image.id} image={image} eager={eager} className="aspect-square rounded-lg" />
              ))}
            </div>
          )}
        </div>
      )}
      {post.reacted && (
        <div className="pl-[46px] sm:pl-14 pt-3">
          <div className="h-8" />
        </div>
      )}
      <div className="space-y-3 pt-3 mt-3 border-t border-[var(--line)]">
        {post.lastReply && (
          <div className="ml-1 border-l border-[var(--line)] pl-3 sm:pl-4">
            {post.replyCount > 1 && <p className="mb-1.5 text-xs font-medium text-[#4752c4]">{tx("k9", { p0: String(post.replyCount), p1: String(who) })}</p>}
            <div className="flex items-start gap-2 sm:gap-3">
              <Avatar className="h-8 w-8 sm:h-10 sm:w-10 shrink-0 mt-0.5">
                <AvatarImage src={post.lastReply.authorAvatarUrl} alt={post.lastReply.authorName} />
                <AvatarFallback className="text-[11px] sm:text-xs bg-[var(--bg-soft)]">{post.lastReply.authorInitials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 rounded-lg sm:rounded-xl px-2 py-1.5 sm:px-2.5 sm:py-2 border border-[var(--line)] bg-white">
                <p className="text-sm sm:text-[15px] font-semibold [@media(hover:none)]:flex [@media(hover:none)]:min-h-[37px] [@media(hover:none)]:items-center [@media(hover:none)]:gap-1">
                  {post.lastReply.authorName} <span className="text-xs font-normal text-[var(--ink-soft)]">· {post.lastReply.time}</span>
                </p>
                <p className="text-sm sm:text-[15px] break-words whitespace-pre-wrap">{renderRichBulletText(post.lastReply.body)}</p>
              </div>
            </div>
          </div>
        )}
        <p className="flex h-4 items-center gap-1.5 text-xs font-medium text-[var(--brand-green-dark)]">
          <MessageSquare className="h-3.5 w-3.5" />
          {en ? "Reply" : "ตอบกลับ"}
        </p>
      </div>
    </div>
  );
}

/** รูปถ่ายเท่านั้นที่วาดล่วงหน้า — วิดีโอ/เอกสารจองที่ไว้เฉย ๆ */
function Picture({ image, eager, className, natural }: { image: FirstScreenPost["images"][number]; eager: boolean; className: string; natural?: boolean }) {
  const thumbs = useFeedThumbs();
  const photo = attachmentKind(image.mime) !== "doc" && !image.mime?.startsWith("video/") && !!image.url;
  return (
    <div className={cn("overflow-hidden bg-[var(--bg-soft)]", natural && !photo && "aspect-[4/3] max-h-[200px] sm:max-h-[280px]", className)}>
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={feedImageSrc(image.url, thumbs)} alt={image.name} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" // รูปเดี่ยว: สูงตามสัดส่วนรูปไม่เกินเพดาน (ยังไม่มา = จอง 4:3) เหมือนการ์ดจริง
          className={cn("w-full object-cover", natural ? "block aspect-[auto_4/3] max-h-[200px] sm:max-h-[280px]" : "h-full")} />
      )}
    </div>
  );
}

const READY_TIMEOUT_MS = 12_000;

/** ของจริง (หรือโครงรอ) วาดอยู่ข้างใต้ — การ์ดแรกขึ้นและรูปในจอมาแล้วค่อยเอาจอแรกออก · มีการ์ดแล้วกดหรือเลื่อน = เอาออกทันที */
export function FirstScreenCover({ cover, children }: { cover: ReactNode; children: ReactNode }) {
  const [covered, setCovered] = useState(true);
  useEffect(() => {
    if (!covered) return;
    let frame = 0;
    let since = 0;
    const done = () => setCovered(false);
    // ยังไม่มีการ์ดจริง = แตะแล้วคงจอแรกไว้ ดีกว่าย้อนไปโครงรอ
    const touched = () => void (document.querySelector('[id^="report-post-"]') && done());
    const check = (now: number) => {
      const cards = document.querySelectorAll('[id^="report-post-"]');
      if (cards.length > 0) {
        since ||= now;
        const waiting = [...cards].some((card) =>
          [...card.querySelectorAll("img")].some((img) => {
            const box = img.getBoundingClientRect();
            return !img.complete && box.bottom > 0 && box.top < window.innerHeight;
          })
        );
        // เว้นหนึ่งจังหวะให้ฟีดเลื่อนไปตำแหน่งเปิดห้องก่อน
        if (now - since > 100 && (!waiting || now - since > 1500)) return done();
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    const timer = setTimeout(done, READY_TIMEOUT_MS);
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const e of events) window.addEventListener(e, touched, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, touched);
    };
  }, [covered]);
  return (
    <div className="relative h-full">
      {children}
      {covered && <div className="absolute inset-0 z-10 bg-white">{cover}</div>}
    </div>
  );
}

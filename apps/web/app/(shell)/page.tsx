import Link from "next/link";
import { ClockEntry } from "@/components/home/clock-entry";
import { APP_CLOCK_ENABLED } from "@/modules/hr/lib/app-clock";
import { IntentLink } from "@/components/shell/intent-link";
import { redirect } from "next/navigation";
import { getSession, isSuperAdmin } from "@smartboss/auth";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { WORKER_MODULE_KEYS, tr } from "@/modules/daily_worker/i18n";

/** หน้าแรกของคนงาน — ลงเวลา (คนงานรายวัน) + แชท & รีพอต เท่านั้น */
const WORKER_TILE_CODES = ["daily_worker", "chat_report"];
import { Headset, Lock, type LucideIcon } from "lucide-react";
import { MODULE_CARDS, PRIMARY_MODULE_CODES, SECONDARY_FIRST_CODES } from "@/lib/modules";
import { EXTERNAL_APP_GROUPS, appKey, appsInGroup, type ExternalAppGroup } from "@/lib/external-apps";
import { iconByName } from "@/lib/icons";
import { loadShellNav } from "@/lib/nav";
import { AppTileReviewBadge } from "@/modules/report_task/components/shared/app-tile-review-badge";
import { ChatReportTileBadge } from "@/modules/report_task/components/shared/chat-report-tile-badge";
import { PROJECTS_CODE } from "@/modules/report_task/constants";
import { NotifCountBadge } from "@/modules/notifications/notif-count-badge";
import { OnboardingHomeCard } from "@/components/shell/onboarding-home-card";
import { Suspense } from "react";
import { ApprovalsHomeLink } from "@/modules/approvals/components/home-link";
import { callData } from "@/lib/data-api/call";
import { configuredSupportOrg, isSupportOrg } from "@/modules/admin/support-org";
import { useOfficeUiTx } from "@/lib/area-tx/office-ui";
import { getAreaTx } from "@/lib/area-tx/server";

interface AppTile {
  code: string;
  name: string;
  description: string;
  icon: LucideIcon;
  /** สีไอคอน/พื้นไอคอน — โมดูลที่ยังไม่เปิดใช้จะไม่ใช้ค่านี้ */
  color: string;
  colorBg: string;
  /** มีค่า = กดเข้าได้ (บริษัทเปิดใช้ + ผู้ใช้มีสิทธิ์) */
  href?: string;
  /** ล็อกตามค่าบริการ (ช่วงทดลอง/หมดอายุ) — กดแล้วไปหน้าค่าบริการ */
  locked?: boolean;
}

function thaiToday(en: boolean): string {
  return new Intl.DateTimeFormat(en ? "en-GB" : "th-TH", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    calendar: en ? "gregory" : "buddhist",
  }).format(new Date());
}

/**
 * หน้ารวมแอป — เข้าโมดูลด้วยการกดไอคอนตรงกลาง เหมือนหน้าโฮมของมือถือ
 * (ไม่มีรายการโมดูลบนแถบซ้ายอีกแล้ว — แถบซ้ายจะโผล่เฉพาะตอนอยู่ในโมดูล)
 *
 * แบ่งสองฝั่ง: ซ้าย = โมดูลหลักที่บริษัทใช้ทุกวัน (ไอคอนใหญ่กว่า) /
 * ขวา = โมดูลและเครื่องมือที่เหลือ
 */
/**
 * ลิงก์ของการ์ดโมดูล — โมดูลที่หน้าแรกเป็นแค่ตัวเด้งต่อ (แชท & รีพอต: /chat-report
 * เด้งไปแชทหรือรายงานตามสิทธิ์) ลิงก์ตรงไปเมนูแรกที่คนนี้เห็นเลย ไม่ต้องรอเซิร์ฟเวอร์
 * สองรอบ (รอบแรกได้แค่ "ไปที่อื่น") — เมนูถูกกรองตามสิทธิ์มาแล้วใน loadShellNav
 */
const REDIRECT_ONLY_BASES = new Set(["chat_report", "hr", "daily_worker"]);

/** การ์ดโมดูล "งานขาย" / "การตลาด" → หน้ารายการเว็บของทีมนั้น (ถ้ามีเว็บอยู่ในกลุ่ม) */
function externalAppsHref(moduleCode: string): string | undefined {
  const group = (Object.keys(EXTERNAL_APP_GROUPS) as ExternalAppGroup[]).find((g) => EXTERNAL_APP_GROUPS[g].moduleCode === moduleCode);
  return group && appsInGroup(group).length > 0 ? `/sales-marketing/${group}` : undefined;
}
function landingPath(m: { id: string; basePath: string; menus: { path: string }[] } | undefined): string | undefined {
  if (!m) return undefined;
  if (REDIRECT_ONLY_BASES.has(m.id) && m.menus[0]) return m.menus[0].path;
  return m.basePath;
}

export default async function HomePage() {
  const tx = await getAreaTx("office-ui");
  // สองชุดนี้ไม่ขึ้นต่อกัน ขอพร้อมกัน — ตอนอ่านผ่าน API กลาง ต่อคิวกันจะช้า
  const homeSession = await getSession();
  const [nav, homeOrg] = await Promise.all([loadShellNav(), homeSession?.orgId ? callData("homeOrg") : null]);
  if (!nav) redirect("/login");

  const firstName = nav.user.name.split(/\s+/)[0] ?? tx.raw("k158");
  const visible = new Map(nav.modules.map((m) => [m.id, m]));

  // การ์ด "เร็ว ๆ นี้" และเว็บใช้ภายในของทีมเรา (งานขาย/การตลาด/ใช้รถบริษัท) เป็นของบริษัทเราเท่านั้น (ผู้ใช้ 13/12/2569
  // "คนอื่นบริษัทอื่นจะเห็นแค่นี้") — บริษัทเรา = ISSUE_SUPPORT_ORG · ยังไม่ตั้ง env = ซ่อนเฉพาะบริษัทที่สมัครเอง (ของเดิมเห็นเหมือนเดิม)
  const ourCompanyExtras = configuredSupportOrg() ? isSupportOrg(homeOrg) : homeOrg?.signupSource !== "self";

  // 6 โมดูลที่วางแผนไว้ (เปิดแล้ว = กดได้ / ยังไม่เปิด = "เร็ว ๆ นี้")
  const tiles: AppTile[] = MODULE_CARDS.filter((mod) => ourCompanyExtras || visible.has(mod.code)).map((mod) => ({
    code: mod.code,
    name: mod.name,
    description: mod.description,
    icon: mod.icon,
    color: `var(${mod.colorVar})`,
    colorBg: `var(${mod.colorBgVar})`,
    // "งานขาย" / "การตลาด": ยังไม่มีโมดูลจริง = เปิดรายการเว็บของทีมนั้น (Baanpool-Chat / Multi Post
    // — lib/external-apps.ts) แทนการ์ด "เร็ว ๆ นี้" · บริษัทที่เปิดโมดูลจริงแล้ว การ์ดพาไปโมดูลตามเดิม
    href: landingPath(visible.get(mod.code)) ?? (ourCompanyExtras ? externalAppsHref(mod.code) : undefined),
  }));

  // โมดูลที่ถูกล็อกตามค่าบริการ — เห็นไอคอนพร้อมกุญแจ กดแล้วไปหน้าค่าบริการ (ไม่ใช่ผู้ดูแล = ไม่มีลิงก์)
  const lockedTiles = new Set(nav.entitlement?.locked.flatMap((g) => g.tiles) ?? []);
  for (const t of tiles) {
    if (!lockedTiles.has(t.code)) continue;
    t.locked = true;
    t.href = nav.entitlement?.canPay ? "/billing" : undefined;
  }

  // โมดูลที่ติดตั้งเพิ่มภายหลัง (ไม่อยู่ใน 6 การ์ด) — ดึงหน้าตาจาก manifest
  for (const m of nav.modules) {
    if (tiles.some((t) => t.code === m.id)) continue;
    // "แจ้งบัค" ของ user ทั่วไป (issueReportSelfManifest) — Super Admin มี tile
    // "แจ้งบัค" ของตัวเองอยู่แล้ว (admin_issue_report ที่มีเมนู "ตั๋วของฉัน")
    // ไม่โชว์ซ้ำสองอัน
    if (m.id === "issue_report_self" && visible.has("admin_issue_report")) continue;
    tiles.push({
      code: m.id,
      name: m.name,
      description: m.name,
      icon: iconByName(m.icon),
      color: m.color,
      colorBg: m.colorBg,
      href: landingPath(m),
    });
  }

  // เว็บใช้ภายในที่ไม่อยู่ใต้การ์ดทีมไหน (lib/external-apps.ts group "home") — ไอคอนของตัวเอง
  // ฝั่งขวา กดแล้วเปิดไว้ข้างใน SmartBoss (/sales-marketing/app/<key>) แบบเดียวกับเว็บของทีมขาย/การตลาด
  for (const app of ourCompanyExtras ? appsInGroup("home") : []) {
    // เปิดในกรอบข้างใน SmartBoss ได้ก็ต่อเมื่อ "ล็อกอินให้เลย" พร้อมแล้ว (ตั้ง secret ของแอปนั้น = ฝั่งแอปทำ /sso
    // + cookie สำหรับกรอบแล้ว) — ยังไม่พร้อม เปิดเว็บนั้นในหน้าต่างของมันเองแทน: ล็อกอินเองในกรอบไม่ติด
    // เพราะเบราว์เซอร์ (โดยเฉพาะ iPhone) ไม่ส่ง cookie แบบปกติของเว็บอื่นในกรอบ ⇒ ล็อกอินผ่านแล้วเด้งกลับ
    // หน้าล็อกอินวนไป (เจอจริงกับ "ใช้รถบริษัท" 2026-10-07)
    const ssoReady = Boolean(app.sso && process.env[app.sso.secretEnv]);
    tiles.push({
      code: `ext:${appKey(app)}`,
      name: app.name,
      description: app.description,
      icon: app.icon,
      color: app.color,
      colorBg: app.colorBg,
      href: ssoReady ? `/sales-marketing/app/${appKey(app)}` : app.url,
    });
  }

  // โปรเจกต์ขึ้นท้ายสุดของฝั่งขวา (ต่อจากใช้รถบริษัท) — บริษัทที่ไม่ได้เปิดไม่มีไอคอนนี้
  const projectsAt = tiles.findIndex((t) => t.code === PROJECTS_CODE);
  if (projectsAt >= 0) tiles.push(...tiles.splice(projectsAt, 1));
  const hasProjects = projectsAt >= 0;

  // ผู้ให้บริการ (ผู้ดูแลสูงสุดของระบบเท่านั้น) — รวมเรื่องของลูกค้าทุกบริษัท ต่อท้ายโปรเจกต์ (28/12/2569)
  if (homeSession && isSuperAdmin(homeSession)) {
    const name = tx.en ? "Provider" : "ผู้ให้บริการ";
    tiles.push({ code: "provider", name, description: name, icon: Headset, color: "var(--tone-info)", colorBg: "color-mix(in srgb, var(--tone-info) 14%, var(--bg))", href: "/provider" });
  }

  // ฝั่งซ้าย = โมดูลหลัก เรียงตามลำดับที่ตั้งไว้ (ไม่ใช่ลำดับใน tiles)
  const byCode = new Map(tiles.map((t) => [t.code, t]));
  const primary = PRIMARY_MODULE_CODES.map((code) => byCode.get(code)).filter(
    (t): t is AppTile => t !== undefined,
  );
  const primaryCodes = new Set(primary.map((t) => t.code));
  const rank = (code: string) => {
    const i = SECONDARY_FIRST_CODES.indexOf(code);
    return i < 0 ? SECONDARY_FIRST_CODES.length : i;
  };
  // sort ของ JS คงลำดับเดิมของตัวที่เท่ากัน — ตัวที่ไม่อยู่ในรายการยังเรียงเหมือนเดิม
  const secondary = tiles.filter((t) => !primaryCodes.has(t.code)).sort((a, b) => rank(a.code) - rank(b.code));

  // คนงานรายวัน (บทบาท WORKER) — หน้าแรกเหลือแค่สองอย่างที่ใช้จริง ไม่มีการ์ด "เร็ว ๆ นี้" / เว็บของทีมอื่น
  const session = await getSession();
  if (session?.roles.includes(WORKER_ROLE_CODE)) {
    const lang = nav.user.workerLang ?? "my";
    const workerTiles = WORKER_TILE_CODES.map((code) => byCode.get(code))
      .filter((t): t is AppTile => !!t && !!t.href)
      .map((t) => (WORKER_MODULE_KEYS[t.code] ? { ...t, name: tr(lang, WORKER_MODULE_KEYS[t.code]!) } : t));
    const date = new Intl.DateTimeFormat(lang === "th" ? "th-TH" : lang === "en" ? "en-GB" : "my-MM", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "Asia/Bangkok",
      ...(lang === "th" ? { calendar: "buddhist" } : {}),
    }).format(new Date());
    return (
      <div className="mx-auto max-w-md">
        <header className="mb-8 text-center sm:mb-10">
          <h1 className="text-2xl font-semibold text-(--ink)">
            {tr(lang, "hello")}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-(--ink-soft)">{date}</p>
        </header>
        <div className="grid grid-cols-2 gap-x-4 gap-y-7">
          {workerTiles.map((tile) => (
            <AppIcon key={tile.code} tile={tile} size="lg" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-8 text-center sm:mb-10">
        <h1 className="text-2xl font-semibold text-(--ink)">{tx.raw("k159")}{firstName}
        </h1>
        <p className="mt-1 text-sm text-(--ink-soft)">{thaiToday(tx.en)}</p>
      </header>

      {/* ทางเข้าลงเวลา — เฉพาะบริษัทที่เปิดระบบบุคคล และคนที่ต้องลงเวลา */}
      {APP_CLOCK_ENABLED && byCode.get("hr")?.href && !byCode.get("hr")?.locked && <ClockEntry userId={nav.user.id} />}

      {/* เริ่มต้นใช้งาน / วันแรกของคุณ (13/12/2569) */}
      {session?.orgId && (
        <Suspense fallback={null}>
          <ApprovalsHomeLink />
        </Suspense>
      )}
      {session?.orgId && <OnboardingHomeCard self={homeOrg?.signupSource === "self"} session={{ ...session, orgId: session.orgId }} />}

      {/* จอเล็กเรียงบนล่าง (เส้นคั่นเป็นขีดแนวนอน) — md ขึ้นไปแยกซ้าย-ขวา */}
      <div className="grid gap-8 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-0">
        <section className="md:pr-8" data-tour="home-modules">
          <SectionLabel>{tx.raw("k160")}</SectionLabel>
          <div className="grid grid-cols-3 gap-x-2 gap-y-7 sm:gap-x-4">
            {primary.map((tile) => (
              <AppIcon key={tile.code} tile={tile} size="lg" hasProjects={hasProjects} />
            ))}
          </div>
        </section>

        <section className="border-t border-(--line) pt-8 md:border-t-0 md:border-l md:pt-0 md:pl-8">
          <SectionLabel>{tx.raw("k161")}</SectionLabel>
          <div className="grid grid-cols-3 gap-x-2 gap-y-7 sm:grid-cols-4 sm:gap-x-4">
            {secondary.map((tile) => (
              <AppIcon key={tile.code} tile={tile} size="md" />
            ))}
          </div>
        </section>
      </div>

      {visible.size === 0 && (
        <p className="mt-10 text-center text-sm text-(--ink-soft)">{tx.raw("k162")}</p>
      )}
    </div>
  );
}

/** หัวข้อเล็ก ๆ ของแต่ละฝั่ง */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-5 text-center text-xs font-medium tracking-wide text-(--ink-soft) md:text-left">
      {children}
    </h2>
  );
}

/** ไอคอนแอปหนึ่งช่อง — กดได้เมื่อบริษัทเปิดใช้และผู้ใช้มีสิทธิ์ */
function AppIcon({ tile, size = "md", hasProjects = false }: { tile: AppTile; size?: "md" | "lg"; hasProjects?: boolean }) {
  const tx = useOfficeUiTx();
  const { href, icon: Icon } = tile;
  /** ใช้งานได้จริง (ไม่ถูกล็อกตามค่าบริการ) — ตัวเลขแจ้งเตือนขึ้นเฉพาะกรณีนี้ */
  const live = !!href && !tile.locked;

  // โมดูลหลักไอคอนใหญ่กว่า เพื่อให้แยกออกจากฝั่งขวาแม้อยู่จอเดียวกัน
  const box =
    size === "lg"
      ? "h-[80px] w-[80px] rounded-[26px] sm:h-[92px] sm:w-[92px]"
      : "h-[68px] w-[68px] rounded-[22px] sm:h-[76px] sm:w-[76px]";
  const glyph = size === "lg" ? "h-9 w-9 sm:h-11 sm:w-11" : "h-8 w-8 sm:h-9 sm:w-9";

  const body = (
    <>
      <span
        className={
          href
            ? `relative flex ${box} items-center justify-center shadow-(--shadow-card) ring-1 ring-black/[0.04] transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-95`
            : `relative flex ${box} items-center justify-center bg-(--bg) ring-1 ring-(--line)`
        }
        style={href ? { backgroundColor: tile.colorBg } : undefined}
      >
        <Icon
          className={glyph}
          style={{
            color: href ? tile.color : "var(--ink-soft)",
            opacity: href ? 1 : 0.4,
          }}
        />
        {/* มีไอคอนโปรเจกต์แยก = งานในโปรเจกต์นับที่ไอคอนนั้น ไม่นับซ้ำสองไอคอน */}
        {live && tile.code === "report_task" && <AppTileReviewBadge part={hasProjects ? "board" : "tasks"} />}
        {live && tile.code === PROJECTS_CODE && <AppTileReviewBadge part="projects" />}
        {live && tile.code === "chat_report" && <ChatReportTileBadge />}
        {/* "อยากให้เห็นว่าตรงไหนมีแจ้งเตือนอะไรบ้าง...ทำให้หมดกับทุก module"
            — report_task's own badge above มีตรรกะพิเศษของตัวเอง (สแกน
            tasks/posts ตรงๆ ไม่ใช่แค่นับแจ้งเตือน) สองอันนี้ใช้ตัวนับแจ้งเตือน
            ทั่วไปแทน เพราะแจ้งซ่อมบำรุง/HR ไม่มี array งานให้สแกนแบบนั้น */}
        {live && tile.code === "maintenance" && <NotifCountBadge categories={["work_order", "pm", "expense", "purchase_order"]} />}
        {live && tile.code === "hr" && <NotifCountBadge categories={["hr_leave", "hr_attendance"]} />}
        {live && (tile.code === "admin_issue_report" || tile.code === "issue_report_self") && <NotifCountBadge categories={["ticket"]} />}
      {tile.locked && (
          <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-(--brand-navy) text-white ring-2 ring-(--bg)" aria-label={tx.raw("k163")}>
            <Lock className="h-3 w-3" aria-hidden />
          </span>
        )}
        </span>

      <span
        className={
          href
            ? "mt-2 line-clamp-2 text-center text-[13px] font-medium text-(--ink)"
            : "mt-2 line-clamp-2 text-center text-[13px] text-(--ink-soft)"
        }
      >
        {tile.name}
      </span>

      {tile.locked ? (
        <span className="mt-0.5 text-[11px] text-(--ink-soft)">{tx.raw("k164")}</span>
      ) : (
        !href && (
          <span className="mt-0.5 text-[11px] text-(--ink-soft)">{tx.raw("k48")}</span>
        )
      )}
    </>
  );

  if (!href) {
    return (
      <div
        className="flex cursor-default flex-col items-center"
        aria-disabled
        title={tx("k165", { p0: String(tile.name) })}
      >
        {body}
      </div>
    );
  }

  // ลิงก์ออกนอก SmartBoss (เว็บภายนอกที่ยังเปิดในกรอบไม่ได้) — เปิดหน้าต่างใหม่ ไม่พาออกจากแอป
  if (/^https?:\/\//.test(href)) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={tile.description}
        className="group flex flex-col items-center rounded-xl outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/40"
      >
        {body}
      </a>
    );
  }

  return (
    <IntentLink
      href={href}
      title={tile.description}
      // VM 2 core → Prisma pool ~5 connection (คำนวณจาก cores*2+1) — prefetch
      // ค่าเริ่มต้นของ Next.js ยิงทุก tile ที่มองเห็นพร้อมกันตอนหน้านี้โหลด
      // (10 โมดูล) แต่ละหน้าเป็น dynamic route ต้อง query จริง ชน pool จนคลิก
      // จริงต้องรอคิว (เจอเป็นอาการ "กดเมนูรวมแล้วค้าง ต้องพิมพ์ path เอง")
      // ⇒ โหลดรอเฉพาะ tile ที่กำลังจะกด (ชี้ค้าง/แตะ — intent-link.tsx)
      className="group flex flex-col items-center rounded-xl outline-hidden focus-visible:ring-2 focus-visible:ring-(--brand-green)/40"
    >
      {body}
    </IntentLink>
  );
}

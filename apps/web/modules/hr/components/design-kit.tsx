import Link from "next/link";
import { Avatar } from "@smartboss/ui/components/avatar";
import { getTx } from "@/lib/i18n-server";

/**
 * PageHeader — ชื่อหน้า + คำอธิบายบรรทัดเดียว + ปุ่ม action หลัก
 *
 * ไม่ได้เข้าไปแทนที่ระบบหัวข้อของ HrPage/AppScaffold (ซึ่งโมดูลอื่นใช้ร่วมด้วย)
 * — สร้างแยกไว้สำหรับเนื้อหาในหน้าที่ต้องมีหัวข้อย่อยของตัวเอง (เช่นในแต่ละ
 * tab ของหน้าที่จะยุบเมนูเข้าด้วยกันในเฟสถัดไป) เพื่อไม่ต้องแตะ AppScaffold
 * ซึ่งกระทบทุกโมดูล ไม่ใช่แค่ HR
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base font-bold text-(--ink)">{title}</h2>
        {description && (
          <p className="mt-0.5 text-sm text-(--ink-soft)">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * แถวแสดงตัวตนพนักงาน — avatar + ชื่อจริง/นามสกุล + (ชื่อเล่น) จาง + รหัส
 * รูปแบบเดียวที่ควรใช้ซ้ำได้ทุกตาราง/รายการ แทนที่แต่ละหน้าจะประกอบเอง
 * คนละแบบ (ดูปัญหาข้อ 5.4 ของสเปค — ชื่อคนแสดงไม่ตรงกันทั้งแอป)
 */
export function PersonRow({
  fullName,
  nickname,
  employeeCode,
}: {
  fullName: string;
  nickname?: string | null;
  employeeCode?: string | null;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={fullName} />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-(--ink)">
          {fullName}
          {nickname && (
            <span className="ml-1 font-normal text-(--ink-soft)">
              ({nickname})
            </span>
          )}
        </p>
        {employeeCode && (
          <p className="truncate font-mono text-[11px] text-(--ink-soft)">
            {employeeCode}
          </p>
        )}
      </div>
    </div>
  );
}

const SETTINGS_NAV: { href: string; label: string }[] = [
  { href: "/hr/settings", label: "k562" },
  { href: "/hr/settings/attendance", label: "k650" },
  { href: "/hr/settings/devices", label: "k997" },
  { href: "/hr/settings/holidays", label: "k998" },
  { href: "/hr/settings/outings", label: "k999" },
  { href: "/hr/settings/leave-types", label: "k1000" },
  { href: "/hr/settings/names", label: "k1001" },
  // ข้อมูลเป็นของระบบผลงานกลาง (core.performance_settings) — หน้านี้ใช้ฟอร์มตัวเดียวกับ
  // /admin/performance/settings จึงไม่มีสองแหล่งความจริง แต่ไม่ต้องเด้งออกไปหลังบ้าน
  { href: "/hr/settings/scoring", label: "k996" },
  { href: "/hr/settings/statutory", label: "k1002" },
  { href: "/hr/settings/audit", label: "k1003" },
  { href: "/hr/settings/retention", label: "k1004" },
];

/**
 * sub-nav ด้านซ้ายของหน้าตั้งค่า — แทนการ์ดลิงก์ไปหน้าตั้งค่าอื่นที่เคยซ้อนกันอยู่
 * (nav ซ้อน nav) ทุกหน้าย่อยของ /hr/settings ใช้ตัวเดียวกันนี้
 */
export async function SettingsSubnav({ active }: { active: string }) {
  const tx = await getTx("people.page");
  return (
    <nav className="flex shrink-0 flex-row gap-1 overflow-x-auto sm:w-52 sm:flex-col sm:overflow-visible">
      {SETTINGS_NAV.map((item) => {
        const isActive = item.href === active;
        return (
          <Link prefetch={false}
            key={item.href}
            href={item.href}
            className={`shrink-0 rounded-(--radius) px-3 py-2 text-sm whitespace-nowrap ${
              isActive
                ? "bg-(--app-pale,var(--bg-soft)) font-semibold text-(--app-strong,var(--ink))"
                : "text-(--ink-soft) hover:bg-(--bg-soft) hover:text-(--ink)"
            }`}
          >
            {tx.raw(item.label)}
          </Link>
        );
      })}
    </nav>
  );
}

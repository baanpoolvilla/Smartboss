# SmartBoss — เมนูซ้ายกลับเป็นเดิม + แผง "หัวข้อ" ย่อได้ + เต็มจอ (UI เท่านั้น)

> สเปกแยกเฉพาะเรื่องนี้ สำหรับส่งให้ **Claude Code ใน VS Code** ทำต่อ
> อ่านทั้งไฟล์ก่อนเริ่ม · ผ่าน `pnpm typecheck` + `pnpm lint` ก่อนถือว่าเสร็จ
> **ฉบับนี้เขียนใหม่ทั้งไฟล์** (มติล่าสุดหลังคุยกันหลายรอบ) — ยึดไฟล์นี้เป็นหลัก

วันที่: 2026-09-05

---

## เป้าหมาย (มติล่าสุดจากเจ้าของงาน)

ปรับ **UI/เลย์เอาต์เท่านั้น**:
1. **คืนเมนูซ้ายสุด (module nav) กลับเป็นแบบเดิมทุกหน้า** — ยกเลิกที่แก้เป็นแถบไอคอน/hover-expand ทั้งหมด กลับไปเป็นเมนูกว้างมีตัวหนังสือเหมือนเดิม (ทุกโมดูล)
2. **แผง "หัวข้อ" (TopicSidebar) ให้ย่อ/ปิดได้** — เพิ่มปุ่มปิดที่แผงหัวข้อ (คอลัมน์ที่ 2 ของหน้ารายงาน) เพื่อซ่อนเก็บให้จอกว้างขึ้น พร้อมปุ่มเปิดกลับ
3. **เนื้อหาใช้พื้นที่เต็มความกว้าง** — เอา max-width ที่ล็อกไว้ออก (คงไว้จากมติเดิม)
4. **มือถือ** — คง bottom nav เดิม + ย่อกรอบหัวห้องบนมือถือ

## 🚫 ขอบเขต — ห้ามแตะ (สำคัญ)
- **ห้ามยุ่งกับระบบโพสต์/ช่องเขียนโพสต์ (composer)** — `report-composer.tsx`, `report-post-fields.tsx`, `report-card.tsx`, การ์ดโพสต์, แท็บ โพสต์/ไฟล์/สรุป, rich-text toolbar, การแนบไฟล์ → **ใช้ของเดิมทั้งหมด**
- แตะแค่ "กรอบนอก" (เมนูซ้าย + แผงหัวข้อ + ความกว้าง container)

---

## Change 1 — คืนเมนูซ้ายสุด (module nav) เป็นแบบเดิม ทุกหน้า ⏪

**สิ่งที่ต้องทำ:** ย้อนการแก้ที่เปลี่ยน `ModuleRail` เป็นแถบไอคอน/hover-expand ให้กลับเป็นเมนูกว้างมีตัวหนังสือแบบเดิม (เหมือนบน `main` ก่อนหน้า) — มีผลทุกโมดูล (report, HR, admin, chat, …)

ไฟล์: `apps/web/components/shell/shell.tsx` → `ModuleRail` + `RailItem`

วิธีที่ง่ายและปลอดภัยสุด:
- ถ้าการแก้ icon-rail อยู่บน branch แยก (เช่น `feat/shell-nav-fullwidth`) และ `main` ยังเป็นเมนูเดิม → **คืนไฟล์นี้จาก main**:
  `git checkout main -- apps/web/components/shell/shell.tsx`
- หรือถ้าถูก merge ไปแล้ว → คืนค่าให้ตรงของเดิม:
  - `<aside className="hidden w-[200px] shrink-0 flex-col border-r ... lg:flex">` (กว้าง 200px เหมือนเดิม ไม่ใช่ overlay/ไม่ใช่ w-16)
  - โลโก้หัวราง (`<Link href="/">`) แสดง **ไอคอนโมดูล + ชื่อ `module.name`** เหมือนเดิม
  - `RailItem` แสดง **ไอคอน + `<span>{menu.label}</span>` เต็ม** (ไม่ซ่อน label, ไม่มี hover-expand)
- ลบ CSS/logic ที่เพิ่มมาสำหรับ hover-expand ออกให้หมด (transition width, group-hover opacity, placeholder overlay ฯลฯ)

**ผลลัพธ์:** เมนูซ้ายสุดหน้าตาเหมือนก่อนเริ่มโปรเจกต์นี้ ทุกหน้า

---

## Change 2 — แผง "หัวข้อ" (TopicSidebar) ย่อ/ปิดได้ ⭐ (ของใหม่แทน)

แทนที่จะย่อเมนูซ้ายสุด ให้ย่อ **แผงหัวข้อ** (คอลัมน์ที่ 2 ของหน้ารายงาน — ที่มี "หัวข้อ / + หัวข้อใหม่ / ภาพรวม / GL Chats / BPV Chats …") เพื่อเพิ่มพื้นที่ฟีดเมื่อไม่ต้องการรายการหัวข้อ

ไฟล์:
- `apps/web/app/(shell)/report-task/report-feed/page.tsx` — จุดที่ render sidebar: `<div className="hidden lg:flex lg:shrink-0"><TopicSidebar .../></div>` (~บรรทัด 563)
- `apps/web/modules/report_task/components/report-feed/topic-sidebar.tsx` — ส่วนหัวแผง (หัวข้อ + ปุ่ม "หัวข้อใหม่")

สิ่งที่ต้องทำ:
- เพิ่ม state `topicSidebarCollapsed` (เก็บใน **localStorage** เป็น per-user view pref — ให้จำค่าไว้ ไม่ใช่ shared) เช่น key `report_task.topicSidebarCollapsed`
- **ปุ่มย่อ = ปุ่มมีคำว่า "ย่อ" (เจ้าของงานยืนยัน — ต้องมีตัวหนังสือ ไม่ใช่ลูกศรเปล่า):** วางที่หัวแผงหัวข้อ
  - รูปแบบ: ปุ่ม pill เล็ก `« ย่อ` (chevron `«` + ข้อความ "ย่อ") สีเขียว พื้น `greenlt` hover เข้มขึ้น
  - สไตล์อ้าง `collapse-reopen-full-cycle.html` (`.collapseBtn`): `inline-flex items-center gap-1.5; text-xs font-bold; color green; bg greenlt; rounded-full; px-2.5 py-1.5`
  - กดแล้วซ่อนแผงหัวข้อ (คอลัมน์ที่ 2 หาย ฟีดขยายเต็ม) + `title`/`aria-label` = "ย่อแผงหัวข้อ"
- **ปุ่มเปิดกลับ = ปุ่มลอยมีคำว่า "หัวข้อ" (เจ้าของงานยืนยัน):** ปุ่ม **ลอย** ที่ **ขอบซ้ายของฟีด** ด้านบน (แนว top ~74px) — `» หัวข้อ` (chevron `»` + ข้อความ "หัวข้อ")
  - สไตล์อ้าง `collapse-reopen-full-cycle.html` (`.reopenPill`): `position:absolute; left:<ขอบฟีด>; display:flex items-center gap-1.5; bg-white; border (ไม่มีเส้นซ้าย); border-radius:0 22px 22px 0; px-3.5 py-2; color green; text-sm font-bold; shadow บาง; hover greenlt`
  - กดแล้วเปิดแผงหัวข้อกลับ + `title`/`aria-label` = "เปิดหัวข้อ"
  - แสดงเฉพาะตอนย่อ (`lg:` ขึ้นไป); ตอนแผงเปิดอยู่ให้ซ่อนปุ่มนี้
- **ทั้งปุ่มย่อและปุ่มเปิดต้องมีตัวหนังสือกำกับ** ("ย่อ" / "หัวข้อ") ไม่ใช่ไอคอนลูกศรเปล่า ๆ — เพื่อให้ผู้ใช้เข้าใจทันทีว่ากดแล้วเกิดอะไร (อ้าง mockup `collapse-reopen-full-cycle.html`)
- ใส่ transition ให้ย่อ/เปิดลื่น (ความกว้าง/opacity) ไม่กระตุก
- **มือถือไม่เกี่ยว** — บนมือถือแผงหัวข้อเปิดผ่าน Sheet (☰) อยู่แล้ว (ปุ่มย่อนี้ใช้เฉพาะ `lg:` ขึ้นไป)

> อยากได้แค่ปุ่ม toggle ง่าย ๆ ก่อนก็ได้ (ปิด/เปิด) ไม่ต้องมีอนิเมชันหรูก็ได้ — ขอให้ย่อเก็บแล้วฟีดกว้างขึ้นเป็นหลัก

---

## Change 3 — เนื้อหาใช้พื้นที่เต็มจอ (คงจากมติเดิม)

ต้นเหตุ: `apps/web/modules/report_task/components/shared/report-task-scaffold.tsx` (~บรรทัด 117) ส่ง `width="max-w-[1600px]"` เข้า `AppScaffold` → จอกว้างเหลือขอบว่างซ้าย-ขวา
- แก้: เปลี่ยนเป็นเต็มความกว้าง (ตรวจ prop `width`/`fillMaxWidth` ของ `AppScaffold` เช่น `max-w-none`/`w-full`)
- ตรวจ padding แนวนอนของ shell content wrapper / หน้าอื่นในโมดูล ไม่ให้มี `max-w-*`/`mx-auto` ที่บีบไว้ (report-feed มีคอมเมนต์ยืนยัน "Full width, always" อยู่แล้ว)
- ระวัง: หน้าที่เป็นฟอร์ม/ตารางที่ตั้งใจไม่ให้กว้างเกิน ให้คุมความกว้าง *เฉพาะบล็อกนั้น* ไม่ใช่ล็อกทั้ง scaffold กลับ

---

## Change 4 — มือถือ

- `shell.tsx` มี `ModuleBottomNav` (แถบล่าง `lg:hidden`) อยู่แล้ว → เมนูหลักบนมือถืออยู่ล่างเรียบร้อย ไม่ต้องทำใหม่ แค่ยืนยันว่าไม่พังหลัง Change 1
- เนื้อหาเต็มความกว้างบนมือถือ, bottom nav ไม่บังเนื้อหา (`pb-[68px]` มีอยู่แล้ว)

### 4.1 — ย่อ "กรอบหัวห้อง" บนมือถือ (กินพื้นที่เยอะไป)
กรอบหัวห้องในหน้ารายงาน (ชื่อห้อง `#` + `👥 13 คน` + `เวลาส่ง ▾` + แท็บ โพสต์/ไฟล์/สรุป + `กรอง`) บนมือถือสูงมาก ดันฟีดลง — ย่อลงเฉพาะจอมือถือ (เดสก์ท็อปคงเดิม)
- ไฟล์: `report-feed/page.tsx` (บล็อกหัวห้อง ~บรรทัด 640–790)
- แนวทาง: รวมชื่อห้อง + จำนวนคน + เวลาส่ง + กรอง เป็นแถวเดียวบนมือถือ, ลด padding แนวตั้ง, ตัดกรอบ/การ์ดที่ไม่จำเป็น, แท็บทำเป็นแถบบาง
- ขอบเขต: ปรับ "หัวห้อง/chrome" ไม่ใช่เนื้อหาโพสต์

---

## ไฟล์ที่เกี่ยวข้อง
- `apps/web/components/shell/shell.tsx` — **คืน `ModuleRail`/`RailItem` เป็นเมนูกว้างเดิม** (Change 1)
- `apps/web/app/(shell)/report-task/report-feed/page.tsx` — ปุ่มย่อ/เปิดแผงหัวข้อ (Change 2) + ย่อหัวห้องมือถือ (4.1)
- `apps/web/modules/report_task/components/report-feed/topic-sidebar.tsx` — ปุ่มปิดที่หัวแผงหัวข้อ (Change 2)
- `apps/web/modules/report_task/components/shared/report-task-scaffold.tsx` — ปลด `max-w-[1600px]` (Change 3)
- **ห้ามแตะ:** composer / การ์ดโพสต์ / เนื้อหาโพสต์

## วิธีทดสอบ
- **Change 1:** เมนูซ้ายสุดกลับเป็นเมนูกว้างมีตัวหนังสือ ทุกโมดูล (report/HR/admin/…) เหมือนก่อนเริ่มโปรเจกต์ — ไม่มีไอคอน/hover-expand เหลือ
- **Change 2:** หน้ารายงานเดสก์ท็อป กดปุ่มปิดที่แผงหัวข้อ → แผงหาย ฟีดกว้างขึ้น; กดเปิด → แผงกลับมา; รีเฟรชแล้วจำค่าล่าสุด (localStorage)
- **Change 3:** จอกว้าง (≥1920px) เนื้อหาเต็มถึงขอบขวา ไม่มีแถบว่าง
- **Change 4:** มือถือเมนูล่างทำงาน, หัวห้องเตี้ยลง เห็นฟีดมากขึ้น, ☰ เปิดแผงหัวข้อได้
- โพสต์/composer เหมือนเดิมทุกอย่าง
- `pnpm typecheck` + `pnpm lint` ผ่าน

## Rollback
ทำใน branch/PR เดียว เป็น UI ล้วน — ถ้าไม่ชอบ revert ได้ทันที

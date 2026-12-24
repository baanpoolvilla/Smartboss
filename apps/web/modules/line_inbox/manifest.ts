import type { ModuleManifest } from "@/module-registry";

import { LINE_INBOX_CODE, LINE_INBOX_PATH } from "./constants";
import { ALL_LINE_INBOX_PERMS } from "./permissions";

/** สวิตช์รายบริษัทของแชทกลุ่ม LINE (ปิดเป็นค่าเริ่มต้น) — เมนูจริงอยู่ใน "แชท & รีพอต" */
export const lineInboxManifest: ModuleManifest = {
  id: LINE_INBOX_CODE,
  name: "แชทกลุ่ม LINE พาร์ทเนอร์",
  color: "#06C755",
  colorBg: "#ECFDF3",
  basePath: LINE_INBOX_PATH,
  icon: "MessageCircle",
  menus: [],
  permissions: ALL_LINE_INBOX_PERMS,
};

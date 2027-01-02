import "server-only";
import { moduleRegistry } from "@/module-registry";
import { classifyIssueSource, OTHER_MODULE_ID } from "@/modules/admin/issue-source";

export function pageLabel(page: string): string {
  if (!page) return "";
  if (page === "/") return "หน้าหลัก";
  const modules = moduleRegistry.map((m) => ({ id: m.id, name: m.name, color: m.color, icon: m.icon, basePath: m.basePath, menus: m.menus.filter((x) => !x.parent).map((x) => ({ label: x.label, path: x.path })) }));
  const source = classifyIssueSource(page, modules);
  if (source.moduleId !== OTHER_MODULE_ID) return [source.moduleName, source.menuLabel].filter(Boolean).join(" › ");
  // ผู้ใช้ทั่วไปไม่ต้องเห็น path — หาชื่อโมดูลจากต้นทาง ไม่เจอก็บอกกว้าง ๆ
  if (page === "/m" || page.startsWith("/m/")) return "ลงเวลาบนมือถือ";
  // โมดูลที่ครอบหลาย path (เช่น เบิกจ่าย /requests) — ใช้ path ที่ยาวสุดที่ตรง
  const hit = moduleRegistry
    .flatMap((m) => [m.basePath, ...(m.extraPaths ?? [])].map((path) => ({ path, m })))
    .filter(({ path }) => page === path || page.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!hit) return "หน้าอื่นในระบบ";
  const menu = hit.m.menus.find((x) => x.path === hit.path)?.label;
  return [hit.m.name, menu].filter(Boolean).join(" › ");
}

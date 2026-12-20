import { notFound } from "next/navigation";
import { ProjectsLab } from "./projects-lab";

/**
 * ⚠ ตัวอย่างทดลอง (mockup) — "หัวข้อ › โปรเจกต์ › งาน" + แชทหัวข้อเลือกห้องย่อย
 * เปิดได้เฉพาะ localhost (production = 404) · ข้อมูลตัวอย่างในเบราว์เซอร์ ไม่เขียนฐานข้อมูล · ยังไม่ commit
 */
export const dynamic = "force-dynamic";

export default function ProjectsLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ProjectsLab />;
}

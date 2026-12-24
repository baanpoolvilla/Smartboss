import { NextResponse } from "next/server";
import { getSession } from "@smartboss/auth";
import { uploadFilesAction } from "@/modules/requests/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** แนบรูปใบเสร็จ/หลักฐาน — action เดียวกับฟอร์มบนเว็บ (ชนิดไฟล์ ขนาด ลายนิ้วมือกันเบิกซ้ำ อ่านใบเสร็จ) */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "ไม่ได้เข้าสู่ระบบ" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "ส่งไฟล์ไม่สำเร็จ" }, { status: 400 });
  const res = await uploadFilesAction(form);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 422 });
  return NextResponse.json({ files: res.files });
}

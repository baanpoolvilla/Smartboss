import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { readStoredBytes } from "@/lib/storage";
import { lineInboxEnabled } from "@/modules/line_inbox/lib/env";
import { verifyMediaSignature } from "@/modules/line_inbox/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", pdf: "application/pdf" };
const missing = () => new Response("Not found", { status: 404 });

/**
 * รูป/ไฟล์ที่ตอบกลับไปในกลุ่ม LINE — เปิดได้ด้วยลิงก์ที่เซ็นแล้วเท่านั้น (อยู่ใต้ /api/webhooks/ ที่ proxy.ts ปล่อยผ่าน)
 * เสิร์ฟเฉพาะข้อความขาออก · ปิดสวิตช์ = ลิงก์ใช้ไม่ได้
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(req.url).searchParams;
  const variant = query.get("v") ?? "";
  if (!verifyMediaSignature(id, variant, Number(query.get("e")), query.get("s") ?? "")) return missing();
  const row = await crossOrg("auth:lookup-by-globally-unique-external-id", () =>
    prisma.lineGroupMessage.findFirst({ where: { id, direction: "out", unsentAt: null }, select: { orgId: true, fileUrl: true, previewUrl: true, fileName: true } }),
  );
  const url = variant === "preview" ? row?.previewUrl : row?.fileUrl;
  if (!row || !url || !(await lineInboxEnabled(row.orgId))) return missing();
  const key = url.replace(/^\/api\/files\//, "");
  if (!key.startsWith(`${row.orgId}/line-inbox/`) || key.includes("..")) return missing();
  const data = await readStoredBytes(key);
  if (!data) return missing();
  const ext = key.split(".").pop() ?? "";
  const type = TYPES[ext] ?? "application/octet-stream";
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400",
      ...(type.startsWith("image/") ? {} : { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName ?? "file")}` }),
    },
  });
}

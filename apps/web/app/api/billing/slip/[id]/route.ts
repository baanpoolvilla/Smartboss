import { getSession, isSuperAdmin } from "@smartboss/auth";

import { findForReview } from "@/lib/billing/data";
import { readStoredFileAnywhere } from "@/lib/storage";

/** สลิปของลูกค้าให้ทีมแพลตฟอร์มดู — /api/files กันข้ามบริษัทไว้ จึงต้องมีทางนี้เฉพาะ SUPER_ADMIN */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !isSuperAdmin(session)) return new Response("Forbidden", { status: 403 });
  const row = await findForReview((await params).id);
  const file = row && (await readStoredFileAnywhere(row.slipUrl.replace(/^\/api\/files\//, "")));
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.data), { headers: { "Content-Type": file.contentType, "Cache-Control": "private, no-store" } });
}

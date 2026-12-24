import { requireOrg } from "@smartboss/auth";

import { inboxActor, inboxErrorResponse } from "@/modules/line_inbox/lib/actor";
import { groupDetail, unclaimGroup, updateGroup } from "@/modules/line_inbox/lib/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const actor = await inboxActor(await requireOrg());
    return Response.json(await groupDetail(actor.orgId, (await params).id));
  } catch (err) {
    return inboxErrorResponse(err);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await inboxActor(await requireOrg());
    await updateGroup(actor, (await params).id, ((await req.json().catch(() => null)) ?? {}) as Record<string, string>);
    return Response.json({ ok: true });
  } catch (err) {
    return inboxErrorResponse(err);
  }
}

/** เลิกเชื่อมกลุ่ม */
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const actor = await inboxActor(await requireOrg(), "manage");
    await unclaimGroup(actor, (await params).id);
    return Response.json({ ok: true });
  } catch (err) {
    return inboxErrorResponse(err);
  }
}

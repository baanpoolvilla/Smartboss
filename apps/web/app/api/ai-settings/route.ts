import { requireOrg, isSuperAdmin } from "@smartboss/auth";
import { readBriefSettings, saveBriefSettings } from "@/modules/report_task/lib/boss-brief/server";
import { aiSettingsView } from "@/modules/report_task/lib/boss-brief/ai-settings";
import { providerStatus, saveOrgBilling, saveProviderKey, syncActualCost, testAiConnection, testSavedProvider } from "@/modules/report_task/lib/boss-brief/ai-billing";
import { DEFAULT_BRIEF_SETTINGS, providerOfModel } from "@/modules/report_task/lib/boss-brief/types";

export const dynamic = "force-dynamic";

/**
 * หน้าตั้งค่า AI (15/11/2569) — Boss (CEO) ดู+แก้ · SUPER_ADMIN ดู + ตั้งการเชื่อม OpenAI ของบริษัทที่ล็อกอินอยู่
 * GET                                         ทุกอย่างในหน้า
 * POST {action:"settings", monthlyCapThb?, detailModel?, askModel?, assistantEnabled?}   (CEO)
 * POST {action:"rooms", topicIds}             ห้องที่ให้สรุป (CEO)
 * POST {action:"provider", provider, apiKey}  เพิ่ม/ถอด (apiKey:null) คีย์ Claude/Gemini (SUPER_ADMIN — ผู้ให้บริการจัดการให้ทุกบริษัท บริษัทลูกค้าเลือกได้แค่รุ่น)
 * POST {action:"test-provider", provider}     (CEO หรือ SUPER_ADMIN)
 * POST {action:"billing", projectId?, apiKey?, clearKey?} | {action:"test"} | {action:"sync"}   (SUPER_ADMIN)
 */
export async function GET() {
  const session = await requireOrg();
  const boss = session.roles.includes("CEO");
  const sa = isSuperAdmin(session);
  if (!boss && !sa) return Response.json({ error: "เฉพาะ Boss" }, { status: 403 });
  return Response.json(await aiSettingsView(session.orgId, { canEdit: boss, superAdmin: sa }));
}

export async function POST(req: Request) {
  const session = await requireOrg();
  const boss = session.roles.includes("CEO");
  const sa = isSuperAdmin(session);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const view = () => aiSettingsView(session.orgId, { canEdit: boss, superAdmin: sa });
  try {
    if (body.action === "settings" || body.action === "rooms") {
      if (!boss) return Response.json({ error: "เฉพาะ Boss" }, { status: 403 });
      if (body.action === "rooms") {
        const topicIds = Array.isArray(body.topicIds) ? body.topicIds.filter((x): x is string => typeof x === "string") : (await readBriefSettings(session.orgId)).topicIds;
        await saveBriefSettings(session.orgId, { topicIds, enabled: topicIds.length > 0 });
      } else {
        const models = [body.summaryModel, body.detailModel, body.askModel].filter((m): m is string => typeof m === "string");
        if (models.length) {
          const providers = await providerStatus(session.orgId);
          if (models.some((m) => !providers.find((p) => p.id === providerOfModel(m))?.connected)) throw new Error("ยังไม่ได้เชื่อม AI เจ้าของรุ่นนี้");
        }
        await saveBriefSettings(session.orgId, {
          summaryModel: typeof body.summaryModel === "string" ? body.summaryModel : undefined,
          monthlyCapThb: typeof body.monthlyCapThb === "number" ? body.monthlyCapThb : undefined,
          detailModel: typeof body.detailModel === "string" ? body.detailModel : undefined,
          askModel: typeof body.askModel === "string" ? body.askModel : undefined,
          assistantEnabled: typeof body.assistantEnabled === "boolean" ? body.assistantEnabled : undefined,
          instantReview: typeof body.instantReview === "boolean" ? body.instantReview : undefined,
          instantRequestReview: typeof body.instantRequestReview === "boolean" ? body.instantRequestReview : undefined,
          staffAssistant: typeof body.staffAssistant === "boolean" ? body.staffAssistant : undefined,
          staffDailyQuestions: typeof body.staffDailyQuestions === "number" ? body.staffDailyQuestions : undefined,
          assistantDrafts: typeof body.assistantDrafts === "boolean" ? body.assistantDrafts : undefined,
        });
      }
      return Response.json(await view());
    }
    if (body.action === "provider" || body.action === "test-provider") {
      if (!boss && !sa) return Response.json({ error: "เฉพาะ Boss" }, { status: 403 });
      const provider = body.provider;
      if (body.action === "test-provider" && (provider === "openai" || provider === "anthropic" || provider === "google"))
        return Response.json({ ...(await testSavedProvider(session.orgId, provider)), view: await view() });
      if (body.action === "provider" && !sa) return Response.json({ error: "ผู้ให้บริการระบบเป็นคนจัดการ AI ให้" }, { status: 403 });
      if (body.action !== "provider" || (provider !== "anthropic" && provider !== "google")) return Response.json({ error: "ไม่รู้จัก AI เจ้านี้" }, { status: 400 });
      const apiKey = typeof body.apiKey === "string" ? body.apiKey : null;
      if (apiKey === null) {
        // ถอดคีย์ = งานที่ใช้รุ่นของเจ้านี้กลับไปใช้รุ่นเดิมของระบบ ไม่ปล่อยให้พังเงียบ ๆ
        const now = await readBriefSettings(session.orgId);
        const back = (field: "summaryModel" | "askModel" | "detailModel") => (providerOfModel(now[field]) === provider ? DEFAULT_BRIEF_SETTINGS[field] : undefined);
        await saveBriefSettings(session.orgId, { summaryModel: back("summaryModel"), askModel: back("askModel"), detailModel: back("detailModel") });
      }
      await saveProviderKey(session.orgId, provider, apiKey);
      return Response.json(await view());
    }
    if (body.action === "billing" || body.action === "test" || body.action === "sync") {
      if (!sa) return Response.json({ error: "เฉพาะผู้ดูแลระบบสูงสุด" }, { status: 403 });
      if (body.action === "test") return Response.json({ ...(await testAiConnection(session.orgId)), view: await view() });
      if (body.action === "sync") {
        const r = await syncActualCost(session.orgId);
        return Response.json({ ok: !!r, message: r ? `ดึงยอดจริงแล้ว $${r.usd.toFixed(2)}` : "ดึงไม่ได้ — ยังไม่มี OPENAI_ADMIN_KEY หรือ Project ID", view: await view() });
      }
      await saveOrgBilling(session.orgId, {
        projectId: typeof body.projectId === "string" ? body.projectId : undefined,
        apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
        clearKey: body.clearKey === true,
      });
      return Response.json(await view());
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  return Response.json({ error: "ไม่รู้จักคำสั่ง" }, { status: 400 });
}

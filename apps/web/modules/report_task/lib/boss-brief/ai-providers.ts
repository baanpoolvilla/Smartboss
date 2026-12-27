import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

import { AI_PROVIDER_NAME, THINK_ROOM, providerOfModel, type AiProviderId } from "./types";

/**
 * AI เจ้าอื่นนอกจาก OpenAI (27/12/2569 — ผู้ใช้: "เพิ่ม ai ตัวอื่นมาได้ด้วย")
 *
 * โค้ดสรุป/ถาม AI เขียนตามรูปคำสั่งของ OpenAI (chat.completions + responses) — ไฟล์นี้แปลงให้ Claude/Gemini รับรูปเดียวกัน
 * เลือกเจ้าจากชื่อรุ่น (claude-* · gemini-* · อื่น ๆ = OpenAI) · การค้นตามความหมาย (embeddings) ใช้ OpenAI เสมอ
 * คำตอบของเจ้าอื่นมาทีเดียวตอนจบ (ไม่ทยอยพิมพ์) — ลดจุดพลาดเรื่องการเรียกเครื่องมือระหว่างสตรีม
 * เรียกพลาด = โยน error ออกไปตรง ๆ ไม่สลับไปใช้ OpenAI เอง (ค่าใช้จ่ายและข้อมูลต้องไปเจ้าที่เลือกไว้เท่านั้น)
 */
export type OtherProvider = Exclude<AiProviderId, "openai">;

const geminiBase = () => process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/";
const TIMEOUT_MS = 120_000;

type Tool = { name: string; description?: string | null; parameters?: unknown };
type Turn =
  | { kind: "user"; text: string; images: string[] }
  | { kind: "assistant"; text: string }
  | { kind: "raw"; raw: unknown }
  | { kind: "result"; id: string; output: string };
type Ask = { model: string; system: string; turns: Turn[]; tools: Tool[]; noMoreTools: boolean; maxOut: number; json: boolean };
type Reply = { text: string; calls: { id: string; name: string; args: string }[]; raw: unknown; input: number; output: number };

const DATA_URL = /^data:([^;]+);base64,(.*)$/s;

async function askClaude(apiKey: string, q: Ask): Promise<Reply> {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS });
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  let results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
  const flush = () => {
    if (results.length) messages.push({ role: "user", content: results });
    results = [];
  };
  for (const t of q.turns) {
    if (t.kind === "result") {
      results.push({ type: "tool_result", tool_use_id: t.id, content: t.output });
      continue;
    }
    flush();
    if (t.kind === "raw") messages.push({ role: "assistant", content: t.raw as Anthropic.Beta.BetaContentBlockParam[] });
    else if (t.kind === "assistant") messages.push({ role: "assistant", content: t.text || "-" });
    else {
      const images = t.images.flatMap((url): Anthropic.Beta.BetaContentBlockParam[] => {
        const m = DATA_URL.exec(url);
        return m ? [{ type: "image", source: { type: "base64", media_type: m[1] as "image/jpeg", data: m[2]! } }] : [];
      });
      messages.push({ role: "user", content: [...images, { type: "text", text: t.text || "-" }] });
    }
  }
  flush();
  const system = [q.system, q.json ? "ตอบเป็น JSON ก้อนเดียวเท่านั้น ห้ามมีข้อความอื่นหรือเครื่องหมาย ``` ครอบ" : ""].filter(Boolean).join("\n\n");
  const res = await client.beta.messages.create({
    model: q.model,
    max_tokens: q.maxOut + THINK_ROOM,
    ...(system ? { system } : {}),
    messages,
    output_config: { effort: "low" },
    ...(q.tools.length
      ? {
          tools: q.tools.map((t) => ({ name: t.name, description: t.description ?? "", input_schema: (t.parameters ?? { type: "object", properties: {} }) as Anthropic.Beta.BetaTool.InputSchema })),
          ...(q.noMoreTools ? { tool_choice: { type: "none" as const } } : {}),
        }
      : {}),
    // ให้ฝั่ง Anthropic ส่งต่อรุ่นสำรองเมื่อรุ่นหลักไม่ตอบ — Haiku ไม่มีตัวเลือกนี้
    ...(q.model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const }),
  });
  if (res.stop_reason === "refusal") throw new Error("Claude ไม่ตอบคำถามนี้ ลองถามใหม่ด้วยคำอื่น");
  return {
    text: res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""),
    calls: res.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, args: JSON.stringify(b.input ?? {}) }] : [])),
    raw: res.content,
    input: res.usage.input_tokens,
    output: res.usage.output_tokens,
  };
}

async function askGemini(apiKey: string, q: Ask): Promise<Reply> {
  const client = new OpenAI({ apiKey, baseURL: geminiBase(), timeout: TIMEOUT_MS });
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = q.system ? [{ role: "system", content: q.system }] : [];
  for (const t of q.turns) {
    if (t.kind === "result") messages.push({ role: "tool", tool_call_id: t.id, content: t.output });
    // ส่งข้อความของ AI กลับทั้งก้อนตามที่ได้มา — Gemini แนบลายเซ็นความคิดไว้ใน tool_calls ถ้าตัดออกรอบถัดไปจะโดนปฏิเสธ
    else if (t.kind === "raw") messages.push(t.raw as OpenAI.Chat.ChatCompletionMessageParam);
    else if (t.kind === "assistant") messages.push({ role: "assistant", content: t.text || "-" });
    else
      messages.push({
        role: "user",
        content: t.images.length ? [{ type: "text", text: t.text || "-" }, ...t.images.map((url) => ({ type: "image_url" as const, image_url: { url } }))] : t.text || "-",
      });
  }
  const res = await client.chat.completions.create({
    model: q.model,
    max_tokens: q.maxOut + THINK_ROOM,
    // คิดน้อยที่สุดที่รุ่นยอมรับ — ไม่งั้นส่วนคิดกินความยาวคำตอบจนได้ JSON ขาด
    reasoning_effort: "low",
    messages,
    ...(q.json ? { response_format: { type: "json_object" as const } } : {}),
    ...(q.tools.length
      ? {
          tools: q.tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description ?? "", parameters: (t.parameters ?? { type: "object", properties: {} }) as Record<string, unknown> } })),
          tool_choice: q.noMoreTools ? ("none" as const) : ("auto" as const),
        }
      : {}),
  });
  const message = res.choices[0]?.message;
  if (!message) throw new Error("Gemini ไม่ได้ส่งคำตอบกลับมา");
  const input = res.usage?.prompt_tokens ?? 0;
  return {
    text: message.content ?? "",
    calls: (message.tool_calls ?? []).flatMap((c) => (c.type === "function" ? [{ id: c.id, name: c.function.name, args: c.function.arguments }] : [])),
    raw: message,
    input,
    // รวมโทเคนที่ใช้คิด (คิดเงินเป็นขาออก)
    output: Math.max(res.usage?.completion_tokens ?? 0, (res.usage?.total_tokens ?? 0) - input),
  };
}

const ADAPTERS: Record<OtherProvider, (apiKey: string, q: Ask) => Promise<Reply>> = { anthropic: askClaude, google: askGemini };

/** ตัดให้เหลือ JSON ก้อนเดียว — บางรุ่นครอบ ``` หรือเกริ่นนำแม้สั่งแล้ว */
export function jsonOnly(text: string): string {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  return from >= 0 && to > from ? text.slice(from, to + 1) : text;
}

type Item = { type?: string; role?: string; content?: unknown; raw?: unknown; call_id?: string; output?: unknown };

/** รายการ input แบบ Responses API → ลำดับบทสนทนากลาง */
export function turnsOf(input: unknown): Turn[] {
  if (typeof input === "string") return [{ kind: "user", text: input, images: [] }];
  return (input as Item[]).flatMap((x): Turn[] => {
    if (x.type === "provider_raw") return [{ kind: "raw", raw: x.raw }];
    if (x.type === "function_call_output") return [{ kind: "result", id: x.call_id ?? "", output: String(x.output ?? "") }];
    // ข้อความ/การเรียกเครื่องมือที่ไฟล์นี้สร้างเอง อยู่ในก้อน raw แล้ว
    if (x.type === "message" || x.type === "function_call") return [];
    if (x.role === "assistant") return [{ kind: "assistant", text: String(x.content ?? "") }];
    if (typeof x.content === "string") return [{ kind: "user", text: x.content, images: [] }];
    const parts = (x.content ?? []) as { type: string; text?: string; image_url?: string }[];
    return [{ kind: "user", text: parts.flatMap((p) => (p.type === "input_text" ? [p.text ?? ""] : [])).join("\n"), images: parts.flatMap((p) => (p.type === "input_image" && p.image_url ? [p.image_url] : [])) }];
  });
}

/**
 * client หน้าตาเหมือน OpenAI ที่ส่งงานไปตามเจ้าของรุ่น
 * openai = ตัวจริงของบริษัท (สร้างเมื่อใช้ — บริษัทที่ไม่มีคีย์ OpenAI ยังใช้เจ้าอื่นได้)
 */
export function routedClient(keys: Partial<Record<OtherProvider, string>>, openai: () => OpenAI): OpenAI {
  // รอบสุดท้ายของการถามจะไม่ส่งเครื่องมือมา แต่บทสนทนามีการเรียกเครื่องมืออยู่ — Claude ต้องได้รายการเดิม (ห้ามเรียกเพิ่มด้วย tool_choice)
  let lastTools: Tool[] = [];
  const send = async (provider: OtherProvider, q: Ask): Promise<Reply> => {
    const key = keys[provider];
    if (!key) throw new Error(`ยังไม่ได้เชื่อม ${AI_PROVIDER_NAME[provider]} — ใส่คีย์หรือเลือกรุ่นอื่นในหน้าตั้งค่า AI`);
    return ADAPTERS[provider](key, q);
  };

  const chat = async (params: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming) => {
    const provider = providerOfModel(params.model);
    if (provider === "openai") return openai().chat.completions.create(params);
    const system = params.messages.flatMap((m) => (m.role === "system" ? [String(m.content)] : [])).join("\n\n");
    const turns = params.messages.flatMap((m): Turn[] =>
      m.role === "user" ? [{ kind: "user", text: String(m.content), images: [] }] : m.role === "assistant" ? [{ kind: "assistant", text: String(m.content ?? "") }] : [],
    );
    const json = params.response_format?.type === "json_object";
    const r = await send(provider, { model: params.model, system, turns, tools: [], noMoreTools: false, maxOut: params.max_completion_tokens ?? 4000, json });
    return { choices: [{ message: { content: json ? jsonOnly(r.text) : r.text } }], usage: { prompt_tokens: r.input, completion_tokens: r.output } };
  };

  const respond = async (params: OpenAI.Responses.ResponseCreateParams) => {
    const model = String(params.model);
    const provider = providerOfModel(model);
    if (provider === "openai") return openai().responses.create(params);
    const given = (params.tools ?? []) as unknown as Tool[];
    if (given.length) lastTools = given;
    const turns = turnsOf(params.input);
    const usedTools = turns.some((t) => t.kind === "raw");
    const r = await send(provider, {
      model,
      system: params.instructions ?? "",
      turns,
      tools: given.length ? given : usedTools ? lastTools : [],
      noMoreTools: !given.length && usedTools,
      maxOut: params.max_output_tokens ?? 2500,
      json: false,
    });
    const response = {
      output_text: r.text,
      output: [
        { type: "provider_raw", raw: r.raw },
        ...r.calls.map((c) => ({ type: "function_call", call_id: c.id, name: c.name, arguments: c.args })),
      ],
      usage: { input_tokens: r.input, output_tokens: r.output },
    };
    if (!params.stream) return response;
    return (async function* () {
      if (r.text) yield { type: "response.output_text.delta", delta: r.text };
      yield { type: "response.completed", response };
    })();
  };

  return {
    chat: { completions: { create: chat } },
    responses: { create: respond },
    embeddings: { create: (p: OpenAI.EmbeddingCreateParams) => openai().embeddings.create(p) },
    models: { list: () => openai().models.list() },
  } as unknown as OpenAI;
}

/** ทดสอบคีย์ด้วยการขอรายชื่อรุ่น (ไม่เสียเงิน) */
export async function testProviderKey(provider: OtherProvider, apiKey: string): Promise<{ ok: boolean; message: string }> {
  const name = AI_PROVIDER_NAME[provider];
  try {
    if (provider === "anthropic") await new Anthropic({ apiKey, timeout: 20_000 }).models.list();
    else await new OpenAI({ apiKey, baseURL: geminiBase(), timeout: 20_000 }).models.list();
    return { ok: true, message: `เชื่อมต่อ ${name} ได้` };
  } catch (e) {
    const status = (e as { status?: number }).status;
    return { ok: false, message: status === 401 || status === 403 || status === 400 ? `${name} ไม่รับคีย์นี้` : `เชื่อมต่อ ${name} ไม่ได้: ${(e as Error).message.slice(0, 120)}` };
  }
}

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { routedClient, testProviderKey } from "./ai-providers";

/** เซิร์ฟเวอร์ AI จำลอง — พูดรูปแบบของ Claude (/v1/messages) และ Gemini แบบ OpenAI (/chat/completions) */
const seen: { path: string; key: string; body: Record<string, unknown> }[] = [];
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const key = String(req.headers["x-api-key"] ?? req.headers.authorization ?? "");
      const path = req.url!.split("?")[0]!;
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      seen.push({ path, key, body });
      const send = (status: number, json: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
      if (key.includes("bad")) return send(401, { error: { message: "bad key" } });
      if (path.endsWith("/models")) return send(200, { object: "list", data: [], has_more: false });
      const messages = body.messages as { role: string; content: unknown }[];
      const answered = JSON.stringify(messages).includes("ผลจากเครื่องมือ");
      if (path === "/v1/messages")
        return send(200, {
          id: "msg_1", type: "message", role: "assistant", model: body.model,
          content: answered ? [{ type: "text", text: "มีงานค้าง 2 งาน" }] : [{ type: "tool_use", id: "toolu_1", name: "find", input: { q: "ค้าง" } }],
          stop_reason: answered ? "end_turn" : "tool_use",
          usage: { input_tokens: 100, output_tokens: 20 },
        });
      return send(200, {
        id: "c1", object: "chat.completion", created: 0, model: body.model,
        choices: [{
          index: 0, finish_reason: "stop",
          message: body.response_format
            ? { role: "assistant", content: '```json\n{"headline":"ok"}\n```' }
            : answered
              ? { role: "assistant", content: "มีงานค้าง 2 งาน" }
              : { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "find", arguments: '{"q":"ค้าง"}' }, extra_content: { google: { thought_signature: "SIG" } } }] },
        }],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 150 },
      });
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ANTHROPIC_BASE_URL = base;
  process.env.GEMINI_BASE_URL = `${base}/gemini/`;
});
afterAll(() => void server.close());

const tool = { type: "function" as const, name: "find", description: "ค้น", strict: false, parameters: { type: "object", properties: { q: { type: "string" } } } };
const noOpenAi = () => {
  throw new Error("ห้ามเรียก OpenAI");
};

/** วงเดียวกับ askCompany: ถาม → เรียกเครื่องมือ → ส่งผลกลับ → รอบสุดท้ายไม่ส่งเครื่องมือ (สตรีม) */
async function askLoop(model: string) {
  const client = routedClient({ anthropic: "sk-ant-good", google: "goog-good" }, noOpenAi as never);
  const input: unknown[] = [{ role: "user", content: "มีงานค้างไหม" }];
  const first = await client.responses.create({ model, instructions: "ระบบ", input: input as never, tools: [tool], max_output_tokens: 500 });
  const call = first.output.find((o) => o.type === "function_call") as { call_id: string; name: string };
  input.push(...first.output, { type: "function_call_output", call_id: call.call_id, output: "ผลจากเครื่องมือ: 2" });
  const events = await client.responses.create({ model, instructions: "ระบบ", input: input as never, max_output_tokens: 500, stream: true });
  let text = "";
  let usage: { input_tokens: number; output_tokens: number } | undefined;
  for await (const e of events as AsyncIterable<{ type: string; delta?: string; response?: { usage: typeof usage } }>) {
    if (e.type === "response.output_text.delta") text += e.delta;
    if (e.type === "response.completed") usage = e.response!.usage;
  }
  return { call, text, usage, last: seen.at(-1)!.body };
}

describe("AI เจ้าอื่น", () => {
  it("Claude: เรียกเครื่องมือแล้วตอบได้ รอบสุดท้ายยังส่งรายการเครื่องมือแต่ห้ามเรียกเพิ่ม", async () => {
    const r = await askLoop("claude-sonnet-5-6");
    expect(r.call.name).toBe("find");
    expect(r.text).toBe("มีงานค้าง 2 งาน");
    expect(r.usage).toEqual({ input_tokens: 100, output_tokens: 20 });
    expect(r.last.tool_choice).toEqual({ type: "none" });
    expect(r.last.tools).toHaveLength(1);
    expect(JSON.stringify(r.last.messages)).toContain('"tool_use_id":"toolu_1"');
  });

  it("Claude Haiku ไม่ส่งตัวเลือกรุ่นสำรอง (รุ่นนี้ไม่รองรับ) ส่วน Sonnet ส่ง", async () => {
    await askLoop("claude-haiku-5-5");
    expect(seen.at(-1)!.body).not.toHaveProperty("fallbacks");
    await askLoop("claude-sonnet-5-6");
    expect(seen.at(-1)!.body.fallbacks).toBe("default");
  });

  it("Gemini: ส่งลายเซ็นความคิดกลับครบ และนับโทเคนที่ใช้คิดเป็นขาออก", async () => {
    const r = await askLoop("gemini-3.8-flash");
    expect(r.text).toBe("มีงานค้าง 2 งาน");
    expect(r.usage).toEqual({ input_tokens: 100, output_tokens: 50 });
    expect(JSON.stringify(r.last.messages)).toContain('"thought_signature":"SIG"');
    expect(r.last.tool_choice).toBe("none");
  });

  it("งานสรุปแบบ JSON ตัดเครื่องหมายครอบออกให้", async () => {
    const client = routedClient({ google: "goog-good" }, noOpenAi as never);
    const res = await client.chat.completions.create({ model: "gemini-3.5-flash-lite", response_format: { type: "json_object" }, max_completion_tokens: 100, messages: [{ role: "user", content: "สรุป" }] });
    expect(JSON.parse(res.choices[0]!.message.content!)).toEqual({ headline: "ok" });
  });

  it("ไม่มีคีย์ของเจ้าที่เลือก = แจ้งผิดพลาด ไม่สลับไป OpenAI เอง", async () => {
    const client = routedClient({}, noOpenAi as never);
    await expect(client.responses.create({ model: "claude-opus-5-6", input: "hi" })).rejects.toThrow("ยังไม่ได้เชื่อม");
  });

  it("ทดสอบคีย์", async () => {
    expect((await testProviderKey("anthropic", "sk-ant-good")).ok).toBe(true);
    expect((await testProviderKey("google", "goog-good")).ok).toBe(true);
    expect((await testProviderKey("anthropic", "sk-ant-bad")).ok).toBe(false);
  });
});

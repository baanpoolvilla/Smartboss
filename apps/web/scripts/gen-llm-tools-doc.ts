// เอกสารเครื่องมือของผู้ช่วย AI (TOR แถว 55): cd apps/web && npx tsx scripts/gen-llm-tools-doc.ts → docs/api/llm-tools.{md,json}
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { llmToolsDoc } from "../modules/report_task/lib/boss-brief/company-ai-tools";

const { json, md } = llmToolsDoc();
const dir = resolve(__dirname, "../../../docs/api");
writeFileSync(resolve(dir, "llm-tools.json"), json);
writeFileSync(resolve(dir, "llm-tools.md"), md);
console.log("สร้าง docs/api/llm-tools.md และ .json แล้ว");

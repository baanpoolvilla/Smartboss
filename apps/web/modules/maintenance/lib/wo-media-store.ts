import "server-only";

import { putFile } from "@/lib/storage";
import { videoExtOf } from "./wo-media";

/** เก็บรูป/วิดีโอของใบงาน — putFile ปกติรู้จักแค่นามสกุลรูป (อย่างอื่นตกเป็น .jpg) จึงตรวจเนื้อไฟล์วิดีโอแล้วกำหนดนามสกุลเอง */
export async function putWoFiles(prefix: string, files: File[]): Promise<string[]> {
  const urls: string[] = [];
  for (const f of files) {
    if (!f || typeof f.arrayBuffer !== "function" || f.size === 0) continue;
    const ext = videoExtOf(new Uint8Array(await f.slice(0, 12).arrayBuffer()), f.name);
    urls.push(await putFile(prefix, f, ext ? { ext } : undefined));
  }
  return urls;
}

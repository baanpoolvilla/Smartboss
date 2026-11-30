// heic-convert ไม่มี types — ใช้แค่แปลง HEIC เป็น JPEG ในหน้าดูไฟล์ (lib/doc-preview-server.ts)
declare module "heic-convert" {
  export default function convert(opts: { buffer: Buffer | Uint8Array; format: "JPEG" | "PNG"; quality?: number }): Promise<ArrayBuffer>;
}

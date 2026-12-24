/**
 * ค่าตั้ง S3 client ที่ใช้ร่วมกันระหว่างเว็บ (lib/storage) กับสคริปต์ย้ายไฟล์ (scripts/storage-migrate.mjs)
 * ไฟล์นี้ต้องรันด้วย node เปล่า ๆ ได้ — ห้าม import "server-only" หรือ path "@/..."
 */

/** ที่เก็บของผู้ให้บริการภายนอกที่รองรับ: DigitalOcean Spaces และ Cloudflare R2 */
export function isCloudObjectHost(endpoint) {
  if (!endpoint) return false;
  try {
    const host = new URL(endpoint).hostname;
    return host.endsWith(".r2.cloudflarestorage.com") || host.endsWith(".digitaloceanspaces.com");
  } catch {
    return false;
  }
}

/**
 * @param {{ region?: string, endpoint?: string, accessKeyId: string, secretAccessKey: string }} t
 * @returns {import("@aws-sdk/client-s3").S3ClientConfig}
 */
export function s3ClientConfig(t) {
  return {
    region: t.region || "auto",
    // AWS S3 แท้ ๆ ไม่ต้องตั้ง endpoint · MinIO/R2/Spaces ใช้ path-style
    ...(t.endpoint ? { endpoint: t.endpoint, forcePathStyle: true } : {}),
    // SDK รุ่นใหม่แนบ checksum ให้ทุกคำขอโดยปริยาย ซึ่งที่เก็บที่ไม่ใช่ AWS รองรับไม่ครบ
    // — ปิดเฉพาะ R2/Spaces · MinIO ทำงานแบบเดิมทุกอย่าง
    ...(isCloudObjectHost(t.endpoint)
      ? { requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" }
      : {}),
    credentials: { accessKeyId: t.accessKeyId, secretAccessKey: t.secretAccessKey },
  };
}

/**
 * อ่านที่เก็บหนึ่งชุดจาก env ตามคำนำหน้า เช่น "S3_", "S3_FALLBACK_" — ค่าไม่ครบ = null
 * @param {Record<string, string | undefined>} env
 * @param {string} prefix
 */
export function s3TargetFromEnv(env, prefix) {
  const bucket = env[`${prefix}BUCKET`];
  const accessKeyId = env[`${prefix}ACCESS_KEY_ID`];
  const secretAccessKey = env[`${prefix}SECRET_ACCESS_KEY`];
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    bucket,
    accessKeyId,
    secretAccessKey,
    endpoint: env[`${prefix}ENDPOINT`] || undefined,
    region: env[`${prefix}REGION`] || "auto",
  };
}

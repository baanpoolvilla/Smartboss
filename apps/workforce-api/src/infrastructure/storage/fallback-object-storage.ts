import { S3ObjectStorage } from './s3-object-storage';
import type { ObjectStorage, PutObjectInput, SignedUrlOptions } from './object-storage';

/**
 * ช่วงย้ายที่เก็บ (docs/storage-cloud-runbook.md): ไฟล์ที่ยังไม่มีในที่เก็บหลักอ่านจากที่เก่า
 * ไฟล์ใหม่เขียนลงที่เก็บหลักอย่างเดียว · ลบ = ลบทั้งสองที่ (ที่เก่าก่อน ไม่งั้นไฟล์กลับมาได้)
 */
export class FallbackObjectStorage implements ObjectStorage {
  readonly driver: ObjectStorage['driver'];

  constructor(
    private readonly primary: ObjectStorage,
    private readonly old: ObjectStorage,
  ) {
    this.driver = primary.driver;
  }

  put(input: PutObjectInput): Promise<void> {
    return this.primary.put(input);
  }

  async get(key: string): Promise<Buffer> {
    try {
      return await this.primary.get(key);
    } catch (error) {
      if (await this.old.exists(key)) return this.old.get(key);
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    return (await this.primary.exists(key)) || this.old.exists(key);
  }

  async delete(key: string): Promise<void> {
    await this.old.delete(key);
    await this.primary.delete(key);
  }

  async createSignedDownloadUrl(key: string, options?: SignedUrlOptions): Promise<string> {
    const useOld = !(await this.primary.exists(key)) && (await this.old.exists(key));
    return (useOld ? this.old : this.primary).createSignedDownloadUrl(key, options);
  }
}

/**
 * ตั้ง STORAGE_FALLBACK_BUCKET + กุญแจครบ = ห่อด้วยที่เก็บเก่า · ไม่ตั้ง = คืนตัวเดิม
 * อ่านจาก env ตรง ๆ เพราะใช้ชั่วคราวช่วงย้ายเท่านั้น (path-style เสมอ = MinIO/R2/Spaces)
 */
export function withFallback(
  primary: ObjectStorage,
  env: Record<string, string | undefined>,
  defaultTtlSeconds?: number,
): ObjectStorage {
  const bucket = env['STORAGE_FALLBACK_BUCKET'];
  const accessKeyId = env['STORAGE_FALLBACK_ACCESS_KEY_ID'];
  const secretAccessKey = env['STORAGE_FALLBACK_SECRET_ACCESS_KEY'];
  if (!bucket || !accessKeyId || !secretAccessKey) return primary;
  const endpoint = env['STORAGE_FALLBACK_ENDPOINT'];
  return new FallbackObjectStorage(
    primary,
    new S3ObjectStorage({
      bucket,
      region: env['STORAGE_FALLBACK_REGION'] || 'auto',
      accessKeyId,
      secretAccessKey,
      ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
      ...(defaultTtlSeconds === undefined ? {} : { defaultTtlSeconds }),
    }),
  );
}

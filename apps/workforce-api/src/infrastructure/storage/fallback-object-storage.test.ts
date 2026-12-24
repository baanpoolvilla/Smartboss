import { S3Client } from '@aws-sdk/client-s3';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeS3 } from '../../../../web/scripts/storage-fake-s3.mjs';
import { withFallback } from './fallback-object-storage';
import { S3ObjectStorage } from './s3-object-storage';

type Fake = Awaited<ReturnType<typeof startFakeS3>>;
let cloud: Fake;
let old: Fake;

const options = (f: Fake) => ({
  bucket: 'b',
  region: 'us-east-1',
  endpoint: f.endpoint,
  accessKeyId: 'k',
  secretAccessKey: 's',
  forcePathStyle: true,
});
const env = () => ({
  STORAGE_FALLBACK_BUCKET: 'b',
  STORAGE_FALLBACK_ENDPOINT: old.endpoint,
  STORAGE_FALLBACK_REGION: 'us-east-1',
  STORAGE_FALLBACK_ACCESS_KEY_ID: 'k',
  STORAGE_FALLBACK_SECRET_ACCESS_KEY: 's',
});
const file = (key: string) => ({ key, body: Buffer.from(key), contentType: 'text/plain' });

beforeAll(async () => {
  cloud = await startFakeS3();
  old = await startFakeS3();
});
afterAll(async () => {
  await cloud.close();
  await old.close();
});
beforeEach(() => {
  cloud.objects.clear();
  old.objects.clear();
});

describe('header เข้ารหัสตามผู้ให้บริการ', () => {
  it.each([
    ['https://x.r2.cloudflarestorage.com', undefined],
    ['https://sgp1.digitaloceanspaces.com', undefined],
    ['https://files.example.com', 'AES256'],
  ])('%s', async (endpoint, expected) => {
    // ไม่ยิงออกเน็ต — ดักคำสั่งก่อนส่ง
    const send = vi.spyOn(S3Client.prototype, 'send').mockImplementation(async () => ({}));
    try {
      await new S3ObjectStorage({ ...options(cloud), endpoint }).put(file('t1/a.txt'));
      const command = send.mock.calls[0]?.[0] as { input: { ServerSideEncryption?: string } };
      expect(command.input.ServerSideEncryption).toBe(expected);
    } finally {
      send.mockRestore();
    }
  });
});

describe('ที่เก็บเก่าสำรองของระบบบุคคล', () => {
  it('ไม่ตั้ง STORAGE_FALLBACK_* = ได้ตัวเดิม', () => {
    const primary = new S3ObjectStorage(options(cloud));
    expect(withFallback(primary, {})).toBe(primary);
  });

  it('อ่าน/เซ็นลิงก์จากที่เก่าเมื่อที่ใหม่ยังไม่มี · เขียนลงที่ใหม่ · ลบทั้งสองที่', async () => {
    await new S3ObjectStorage(options(old)).put(file('t1/old.txt'));
    const storage = withFallback(new S3ObjectStorage(options(cloud)), env());

    expect((await storage.get('t1/old.txt')).toString()).toBe('t1/old.txt');
    expect(await storage.exists('t1/old.txt')).toBe(true);
    expect(await storage.createSignedDownloadUrl('t1/old.txt')).toContain(old.endpoint);
    await expect(storage.get('t1/none.txt')).rejects.toThrow();

    await storage.put(file('t1/new.txt'));
    expect([...old.objects.keys()]).toEqual(['b/t1/old.txt']);
    expect(await storage.createSignedDownloadUrl('t1/new.txt')).toContain(cloud.endpoint);

    await storage.delete('t1/old.txt');
    expect(old.objects.size).toBe(0);
    expect(await storage.exists('t1/old.txt')).toBe(false);
  });
});

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app';
import { DeviceLimiter, IpLimiter } from './rate-limit';

const PATH = '/api/workforce/v1/device-ingestion/sync-state';
const CADDY = '127.0.0.1';

describe('gateway rate limit (TOR แถว 134)', () => {
  let upstream: Server;
  let url = '';
  let seenForwardedFor: string | undefined;

  beforeAll(async () => {
    upstream = createServer((request, response) => {
      seenForwardedFor = request.headers['x-forwarded-for'] as string | undefined;
      response.end('{}');
    });
    await new Promise<void>((done) => upstream.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`;
  });
  afterAll(() => upstream.close());

  // หยุดเวลาไว้ ไม่ให้เทสต์คร่อมวินาทีแล้วผลแกว่ง
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  const gateway = (ipPerSecond = 100, devicePerMinute = 120) =>
    buildApp({ upstream: url, ipPerSecond, devicePerMinute, logLevel: 'silent' });
  const send = (app: ReturnType<typeof buildApp>, ip: string, extra: Record<string, string> = {}, path = PATH) =>
    app.inject({ method: 'GET', url: path, remoteAddress: CADDY, headers: { 'x-forwarded-for': ip, ...extra } });

  it('ไม่มี x-device-id ก็โดนจำกัดที่ 100/วินาที และวินาทีถัดไปใช้ได้ใหม่', async () => {
    const app = gateway();
    for (let i = 0; i < 100; i += 1) expect((await send(app, '203.0.113.1')).statusCode).toBe(200);
    const blocked = await send(app, '203.0.113.1');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('1');
    expect((await send(app, '203.0.113.2')).statusCode).toBe(200);
    vi.setSystemTime(1_001_000);
    expect((await send(app, '203.0.113.1')).statusCode).toBe(200);
  });

  it('เครื่องสแกน 50 เครื่องหลัง IP ออฟฟิศเดียว ส่งเครื่องละ 2 ครั้งในวินาทีเดียว ผ่านหมด', async () => {
    const app = gateway();
    for (let i = 0; i < 100; i += 1) {
      expect((await send(app, '203.0.113.3', { 'x-device-id': `device-${String(i % 50)}` })).statusCode).toBe(200);
    }
  });

  it('เพดานต่อเครื่องยังทำงาน', async () => {
    const app = gateway(100, 2);
    const codes: number[] = [];
    for (let i = 0; i < 3; i += 1) codes.push((await send(app, '203.0.113.4', { 'x-device-id': 'd1' })).statusCode);
    expect(codes).toEqual([200, 200, 429]);
  });

  it('path ที่ไม่อนุญาตก็นับ แต่ /healthz ไม่นับ', async () => {
    const app = gateway(2);
    const codes: number[] = [];
    for (let i = 0; i < 3; i += 1) codes.push((await send(app, '203.0.113.5', {}, '/wp-login.php')).statusCode);
    expect(codes).toEqual([404, 404, 429]);
    for (let i = 0; i < 5; i += 1) expect((await send(app, '203.0.113.5', {}, '/healthz')).statusCode).toBe(200);
  });

  it('ยิงตรงจากเน็ตแล้วปลอม X-Forwarded-For ไม่ช่วยให้หลุดเพดาน และ API ได้ IP จริง', async () => {
    const app = gateway(2);
    const codes: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const headers = { 'x-forwarded-for': `10.9.9.${String(i)}` };
      codes.push((await app.inject({ method: 'GET', url: PATH, remoteAddress: '198.51.100.7', headers })).statusCode);
    }
    expect(codes).toEqual([200, 200, 429]);
    expect(seenForwardedFor).toBe('198.51.100.7');
  });

  it('หน่วยความจำไม่โตไม่รู้จบ', () => {
    const ips = new IpLimiter(100);
    for (let i = 0; i < 5_000; i += 1) ips.hit(`ip-${String(i)}`, 1_000);
    ips.hit('next', 2_000);
    expect(ips.size).toBe(1);

    const devices = new DeviceLimiter(1, 3);
    for (let i = 0; i < 10; i += 1) expect(devices.over(`d${String(i)}`, 0)).toBe(false);
    expect(devices.size).toBe(3);
    expect(devices.over('d0', 1)).toBe(true);
    devices.over('later', 60_000);
    expect(devices.size).toBe(1);
  });
});

import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { DeviceLimiter, IpLimiter } from './rate-limit';

/**
 * Device gateway — ขอบเขตที่เครื่องสแกนคุยด้วย
 *
 * ทำไมต้องแยกโปรเซส: เครื่องสแกนอยู่ตามไซต์งานและต่อเน็ตสาธารณะ ถ้าให้ยิงเข้า API
 * ตรง ๆ แปลว่า API ที่มีทั้งข้อมูลเงินเดือนและ HR ต้องเปิดสู่อินเทอร์เน็ต
 * gateway ตัวนี้เปิดเฉพาะ path ที่เครื่องต้องใช้ ส่วน API อยู่ในเครือข่ายภายในได้
 *
 * gateway *ไม่* ตรวจลายเซ็นซ้ำ — การตรวจต้องใช้ public key ในฐานข้อมูล การให้
 * gateway ต่อ DB เท่ากับขยายพื้นที่เสี่ยงกลับไปเท่าเดิม หน้าที่ที่นี่คือกรอง path,
 * จำกัดขนาด/อัตรา แล้วส่งต่อ ส่วนการตัดสินใจว่าเชื่อถือได้ไหมเป็นของ API
 */

const PREFIX = '/api/workforce/v1';

/** 1 MB เท่ากับ bodyLimit ของ API — ปฏิเสธที่ขอบดีกว่าปล่อยเข้าไปให้ API ปฏิเสธ */
const BODY_LIMIT = 1_048_576;

/**
 * เฉพาะ path ที่เครื่องสแกนต้องใช้จริง
 * ทุกอย่างนอกรายการนี้ตอบ 404 — เครื่องที่ถูกยึดจึงเข้าถึง endpoint ของ HR ไม่ได้
 */
const ALLOWED: { method: string; path: string | RegExp }[] = [
  { method: 'POST', path: `${PREFIX}/device-activation` },
  { method: 'POST', path: `${PREFIX}/device-ingestion/time-events:batch` },
  { method: 'POST', path: `${PREFIX}/device-ingestion/heartbeats` },
  { method: 'GET', path: `${PREFIX}/device-ingestion/sync-state` },
  { method: 'GET', path: `${PREFIX}/device-ingestion/commands` },
  { method: 'POST', path: `${PREFIX}/device-ingestion/commands:ack` },
  // ซอง template สำหรับ sync ลงเครื่อง (ลายนิ้วมือกลาง) — รับเฉพาะ job id รูปแบบ UUID
  {
    method: 'GET',
    path: /^\/api\/workforce\/v1\/device-ingestion\/template-envelopes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  },
];

export function isAllowed(method: string, path: string): boolean {
  return ALLOWED.some(
    (entry) =>
      entry.method === method && (typeof entry.path === 'string' ? entry.path === path : entry.path.test(path)),
  );
}

/**
 * เชื่อ X-Forwarded-For เฉพาะจาก proxy ในเครื่อง/เครือข่ายภายใน (Caddy ต่อมาจาก 127.0.0.1)
 * ถ้ามีคนยิงพอร์ตนี้ตรงจากเน็ต หัวที่ปลอมมาจะไม่มีผล ใช้ IP ที่ต่อเข้ามาจริง
 */
const TRUSTED_PROXIES = 'loopback, linklocal, uniquelocal';

export interface GatewayOptions {
  upstream: string;
  /** คำขอ/วินาที/IP — TOR แถว 134 */
  ipPerSecond: number;
  /** คำขอ/นาที/เครื่อง — เครื่องปกติส่งไม่เกินไม่กี่ครั้งต่อนาที */
  devicePerMinute: number;
  logLevel?: string;
}

export function buildApp({ upstream: UPSTREAM, ipPerSecond, devicePerMinute, logLevel = 'info' }: GatewayOptions): FastifyInstance {
  const ipLimiter = new IpLimiter(ipPerSecond);
  const deviceLimiter = new DeviceLimiter(devicePerMinute);

  const app = Fastify({
    logger: { level: logLevel },
    bodyLimit: BODY_LIMIT,
    trustProxy: TRUSTED_PROXIES,
    genReqId: () => randomUUID(),
  });

  /*
   * จำกัดต่อ IP ก่อนอ่าน body และก่อนกรอง path — คำขอมั่วที่จะได้ 404 ก็นับ
   * หลายเครื่องในออฟฟิศใช้ IP เดียวกันได้: เครื่องหนึ่งส่งได้ไม่เกิน 120 ครั้ง/นาที = 2 ครั้ง/วินาที
   * ต้องมีราว 50 เครื่องที่ส่งเต็มโควตาพร้อมกันจึงจะถึง 100
   */
  app.addHook('onRequest', async (request, reply) => {
    if (request.url === '/healthz') return;
    const verdict = ipLimiter.hit(request.ip, Date.now());
    if (verdict === 'ok') return;
    if (verdict === 'first-over') request.log.warn({ ip: request.ip }, 'ip exceeded rate limit');
    await reply.status(429).header('retry-after', '1').send({
      type: 'urn:workforce:error:rate-limited',
      title: 'too many requests from this address',
      status: 429,
      code: 'RATE_LIMITED',
      request_id: request.id,
    });
  });

  /*
   * รับ body เป็น Buffer ดิบและส่งต่อโดยไม่แตะ
   *
   * สำคัญมาก: ลายเซ็นของเครื่องคำนวณจาก sha256 ของไบต์ที่ส่งจริง ถ้า gateway parse
   * JSON แล้ว stringify ใหม่ ลำดับ key หรือช่องว่างอาจเปลี่ยน แล้วลายเซ็นจะพังทุกใบ
   */
  // ต้องถอด parser ที่ Fastify ติดมาให้ก่อน — parser ของ application/json ชนะ
  // wildcard เสมอ ถ้าไม่ถอด body จะกลายเป็น object ที่ถูก serialize ใหม่ตอนส่งต่อ
  // แล้วลายเซ็นของทุกเครื่องจะพังพร้อมกัน
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });

  app.get('/healthz', async () => ({ status: 'ok', upstream: UPSTREAM }));

  async function forward(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const path = request.url.split('?')[0] ?? request.url;
    const allowed = isAllowed(request.method, path);

    if (!allowed) {
      await reply.status(404).send({
        type: 'urn:workforce:error:not-found',
        title: 'endpoint not available through the device gateway',
        status: 404,
        code: 'NOT_FOUND',
        request_id: request.id,
      });
      return;
    }

    const deviceId = request.headers['x-device-id'];
    if (typeof deviceId === 'string' && deviceLimiter.over(deviceId, Date.now())) {
      request.log.warn({ deviceId }, 'device exceeded rate limit');
      await reply.status(429).send({
        type: 'urn:workforce:error:rate-limited',
        title: 'too many requests from this device',
        status: 429,
        code: 'RATE_LIMITED',
        request_id: request.id,
      });
      return;
    }

    // ส่งต่อเฉพาะ header ที่จำเป็น — ไม่ยกทั้งชุดเพื่อไม่ให้ header แปลกปลอมทะลุเข้าไป
    const headers: Record<string, string> = { 'x-request-id': String(request.id) };
    for (const name of [
      'content-type',
      'x-device-id',
      'x-device-timestamp',
      'x-device-signature',
      'idempotency-key',
    ]) {
      const value = request.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }

    // IP ที่ตรวจแล้วเท่านั้น — ไม่ส่งหัวเดิมต่อ เพราะ API เชื่อตัวแรกในรายการ
    headers['x-forwarded-for'] = request.ip;

    try {
      const upstream = await fetch(`${UPSTREAM}${request.url}`, {
        method: request.method,
        headers,
        ...(request.method === 'GET' || request.body === undefined
          ? {}
          : { body: request.body as Buffer }),
        signal: AbortSignal.timeout(20_000),
      });

      const payload = Buffer.from(await upstream.arrayBuffer());
      const contentType = upstream.headers.get('content-type');
      if (contentType !== null) void reply.header('content-type', contentType);

      await reply.status(upstream.status).send(payload);
    } catch (error) {
      /*
       * API ล่มหรือช้า — ตอบ 503 เพื่อให้เครื่องเก็บ event ไว้ในคิวแล้วลองใหม่
       * ห้ามตอบ 2xx เด็ดขาด เครื่องจะลบ event ทิ้งทั้งที่ยังไม่มีใครรับ
       */
      request.log.error({ err: error }, 'upstream request failed');
      await reply.status(503).send({
        type: 'urn:workforce:error:upstream-unavailable',
        title: 'ingestion service is temporarily unavailable',
        status: 503,
        code: 'UPSTREAM_UNAVAILABLE',
        request_id: request.id,
      });
    }
  }

  app.route({ method: ['GET', 'POST'], url: '/*', handler: forward });

  return app;
}

import { loadDotenvFile } from '@workforce/config';
import { buildApp } from './app';

loadDotenvFile();

const PORT = Number(process.env['GATEWAY_PORT'] ?? 3200);
const HOST = process.env['GATEWAY_HOST'] ?? '0.0.0.0';
const UPSTREAM = process.env['GATEWAY_UPSTREAM'] ?? 'http://127.0.0.1:3100';

const app = buildApp({
  upstream: UPSTREAM,
  ipPerSecond: Number(process.env['GATEWAY_IP_RATE_LIMIT_PER_SEC'] || 100),
  devicePerMinute: Number(process.env['GATEWAY_RATE_LIMIT'] ?? 120),
  logLevel: process.env['LOG_LEVEL'] ?? 'info',
});

async function start(): Promise<void> {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`device-gateway listening on ${HOST}:${String(PORT)} → ${UPSTREAM}`);
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void app.close().then(() => {
      process.exit(0);
    });
  });
}

start().catch((error: unknown) => {
  app.log.error(error);
  process.exit(1);
});

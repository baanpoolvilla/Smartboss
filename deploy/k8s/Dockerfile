# TOR แถว 32, 71: รองรับ Containerization — อิมเมจเดียวรันได้ทั้ง 4 บริการ (เลือกด้วย command ใน manifest)
# แนะนำ: เครื่องเดียว 4GB ใช้ release.sh + systemd ต่อไป ใช้ไฟล์นี้เมื่อย้ายไปคลัสเตอร์
#   docker build -f deploy/k8s/Dockerfile -t smartboss:VERSION .      (รันที่รากโปรเจกต์ · เครื่อง x64 เท่านั้น)
# ค่า NEXT_PUBLIC_* ถูกฝังลงหน้าเว็บตอน build ใส่ทีหลังไม่ได้ — ส่งด้วย --build-arg
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates poppler-utils libreoffice-writer libreoffice-calc libreoffice-impress ffmpeg fonts-thai-tlwg && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
ARG NEXT_PUBLIC_APP_ORIGIN
ARG NEXT_PUBLIC_LINE_LIFF_ID
COPY . .
RUN pnpm install --frozen-lockfile && pnpm db:generate
# ขั้นตรวจชนิดข้อมูลของ next build กินเกิน 2 GB (เหตุผลเดียวกับ release.sh)
# ค่าฐานข้อมูล/รหัสเป็นค่าหลอก ใช้ในขั้นนี้เท่านั้น ไม่ติดไปกับอิมเมจ
RUN NODE_OPTIONS=--max-old-space-size=3072 \
    DATABASE_URL=postgresql://build:build@127.0.0.1:1/build DATABASE_URL_UNPOOLED=postgresql://build:build@127.0.0.1:1/build \
    JWT_SECRET=build-only-build-only-build-only-0000 \
    pnpm turbo run build && rm -rf .turbo apps/web/.next/cache

FROM base
ENV NODE_ENV=production
# node ต้องเขียนได้: Next เขียน .next/cache ตอนรัน
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
WORKDIR /app/apps/web
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]

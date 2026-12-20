# TOR แถว 32, 71: รองรับ Containerization — อิมเมจเดียวรันได้ทั้ง 4 บริการ (เลือกด้วย command ใน manifest)
# แนะนำ: เครื่องเดียว 4GB ใช้ release.sh + systemd ต่อไป ใช้ไฟล์นี้เมื่อย้ายไปคลัสเตอร์
#   docker build -f deploy/k8s/Dockerfile -t smartboss:VERSION .
FROM node:22-bookworm-slim AS base
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates git poppler-utils libreoffice-writer libreoffice-calc libreoffice-impress ffmpeg fonts-thai-tlwg && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile && pnpm db:generate && pnpm turbo run build

FROM base
ENV NODE_ENV=production
COPY --from=build /app /app
USER node
EXPOSE 3000
CMD ["pnpm", "--filter", "@smartboss/web", "start"]

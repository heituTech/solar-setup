# 光伏 ERP 后端（Egg.js 模块化单体）
# 构建上下文必须是仓库根目录：docker build -f apps/backend/Dockerfile .
FROM node:20-alpine AS deps
WORKDIR /app
# 仅先复制各 workspace 的 package.json，最大化利用依赖层缓存
COPY package.json package-lock.json ./
COPY packages/service-kit/package.json ./packages/service-kit/
COPY packages/pricing-core/package.json ./packages/pricing-core/
COPY apps/backend/package.json ./apps/backend/
COPY apps/frontend/package.json ./apps/frontend/
RUN npm ci --omit=dev

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production \
    EGG_SERVER_ENV=prod \
    HOME=/app \
    PORT=7200

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages ./packages
COPY apps/backend ./apps/backend

RUN mkdir -p /app/apps/backend/storage/files
WORKDIR /app/apps/backend
EXPOSE 7200

# 启动前自动建库 + 迁移；seed 不自动执行（会覆盖库存），需要时手动：
#   docker compose exec backend node scripts/seed.js
CMD ["sh", "-c", "node scripts/create-db.js && node ../../packages/service-kit/migrate.js && exec node ../../node_modules/egg-scripts/bin/egg-scripts.js start --port=${PORT:-7200} --title=solar-erp --workers=${EGG_WORKERS:-2} --daemon=false"]

# 光伏 ERP 前端（Vue3 + Vite，base=/erp/）
# 构建上下文必须是仓库根目录：docker build -f apps/frontend/Dockerfile .
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/service-kit/package.json ./packages/service-kit/
COPY packages/pricing-core/package.json ./packages/pricing-core/
COPY apps/backend/package.json ./apps/backend/
COPY apps/frontend/package.json ./apps/frontend/
RUN npm ci
COPY apps/frontend ./apps/frontend
RUN npm run build --workspace @solar/frontend

FROM nginx:1.27-alpine
COPY apps/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html/erp
EXPOSE 80

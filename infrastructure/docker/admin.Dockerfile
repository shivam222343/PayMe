FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/shared/package.json packages/shared/
COPY apps/admin/package.json apps/admin/

RUN npm install --workspace=@payme/types --workspace=@payme/shared --workspace=@payme/admin

COPY packages/types packages/types
COPY packages/shared packages/shared
COPY apps/admin apps/admin

RUN npm run build --workspace=@payme/types && npm run build --workspace=@payme/shared && npm run build --workspace=@payme/admin

FROM nginx:1.27-alpine
COPY --from=builder /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

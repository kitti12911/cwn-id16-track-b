# syntax=docker/dockerfile:1
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:20-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ARG GIT_COMMIT=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    GIT_COMMIT=${GIT_COMMIT} \
    PORT=3430 \
    HOSTNAME=0.0.0.0
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# db/schema.sql (and friends) are read at runtime from process.cwd()/db
COPY --from=builder /app/db ./db
EXPOSE 3430
CMD ["node", "server.js"]

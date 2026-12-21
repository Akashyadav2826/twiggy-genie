# Production multi-stage Dockerfile for Twiggy Genie + TrustShield
# Uses Node 24 built-in unflagged node:sqlite (zero native C++ addons).

FROM node:24-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.server.json vite.config.ts tailwind.config.js postcss.config.js index.html ./
COPY shared ./shared
COPY server ./server
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/app/data/twiggy_genie.sqlite
# Keep immutable seed dataset outside /app/data so mounting a persistent disk never shadows it
ENV DATA_DIR=/app/seed-data
ENV ALLOW_ADMIN_DEMO_TOGGLE=false

COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY data/*.json ./seed-data/
COPY data/*.csv ./seed-data/

# Persistent SQLite volume mount point
# Note: Railway mounts new persistent volumes as root:root, so run as root (or chown at startup)
# to ensure SQLite can create/open DB_PATH on the mounted volume.
RUN mkdir -p /app/data

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "mkdir -p /app/data && exec node dist/server/server/index.js"]

# syntax=docker/dockerfile:1

# ---- all dependencies (python/g++ only matter if better-sqlite3 has no prebuilt binary) ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build the frontend, then the backend ----
FROM deps AS build
COPY tsconfig.base.json ./
COPY shared ./shared
COPY server ./server
COPY web ./web
RUN npm run build:web && npm run build:server

# ---- production dependencies only ----
FROM deps AS prod-deps
RUN npm prune --omit=dev

# ---- slim runtime ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000 DB_PATH=/app/data/bolkhaata.db
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint
RUN mkdir -p /app/data && chown node:node /app/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["docker-entrypoint"]
CMD ["node", "dist/server/index.js"]

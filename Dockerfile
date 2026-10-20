# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 geoposte \
  && useradd --system --uid 1001 --gid geoposte geoposte

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json prisma7.config.ts ./
COPY prisma ./prisma
COPY src ./src
COPY scripts ./scripts
COPY docker/api/entrypoint.sh /entrypoint.sh

# prisma generate no necesita una DB real; solo el schema.
RUN DATABASE_URL="postgresql://geoposte:geoposte@localhost:5432/geoposte" npx prisma generate \
  && chmod +x /entrypoint.sh \
  && chown -R geoposte:geoposte /app

USER geoposte
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/entrypoint.sh"]

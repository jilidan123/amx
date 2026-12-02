FROM node:24-bookworm-slim AS build

WORKDIR /app

ENV CI=true

RUN npm install -g pnpm@10 --no-fund --no-audit

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY packages ./packages

RUN pnpm install --no-frozen-lockfile
RUN pnpm build

RUN pnpm prune --prod

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    SQLITE_PATH=/app/data/amber-x.sqlite \
    STORAGE_PATH=/app/storage \
    GALLERY_DL_CONFIG=/app/config/gallery-dl.conf \
    GALLERY_DL_ARCHIVE=/app/data/gallery-dl-archive.sqlite3 \
    GALLERY_DL_BIN=gallery-dl \
    COOKIES_PATH=/app/config/cookies.txt \
    PUID=99 \
    PGID=100 \
    UMASK=022

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip ca-certificates tar gzip \
 && pip3 install --no-cache-dir --break-system-packages gallery-dl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY package.json pnpm-workspace.yaml ./
COPY config ./config
COPY docker/entrypoint.sh /usr/local/bin/amber-x-entrypoint.sh
RUN chmod +x /usr/local/bin/amber-x-entrypoint.sh

RUN mkdir -p /app/node_modules/@amber-x \
 && ln -sfn ../../packages/shared /app/node_modules/@amber-x/shared \
 && ln -sfn ../../packages/server /app/node_modules/@amber-x/server \
 && mkdir -p /app/data /app/storage /app/config/backups

VOLUME ["/app/data", "/app/storage", "/app/config"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/amber-x-entrypoint.sh"]
CMD ["node", "packages/server/dist/index.js"]

# The whole app in one image: the server, the web client that it serves, and
# the database initializer (`node apps/server/src/db-init.ts`).

FROM node:24-alpine AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/rules/package.json packages/rules/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM manifests AS web
RUN npm ci
COPY tsconfig*.json ./
COPY packages packages
COPY apps/web apps/web
# The source maps stay out: they are not served.
RUN npm run build -w @sweetroll/web && find apps/web/dist/app -name '*.map' -delete

FROM manifests AS modules
RUN npm ci --omit=dev -w @sweetroll/server

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    SWEETROLL_MEDIA_DIR=/app/data/media \
    SWEETROLL_WEB_DIR=/app/apps/web/dist/app
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/sweetroll-entrypoint
COPY --from=modules /app ./
COPY packages packages
COPY apps/server apps/server
COPY --from=web /app/apps/web/dist/app apps/web/dist/app
# Without a volume the pictures are gone with the container, but the server starts.
RUN mkdir -p data/media && chown node:node data/media
EXPOSE 3000
ENTRYPOINT ["sweetroll-entrypoint"]
CMD ["node", "apps/server/src/main.ts"]

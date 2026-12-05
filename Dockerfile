FROM oven/bun:1.3.14-alpine AS bun
FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/game/package.json packages/game/package.json
COPY packages/runner/package.json packages/runner/package.json
COPY packages/web/package.json packages/web/package.json
COPY packages/agent/package.json packages/agent/package.json
RUN bun install --frozen-lockfile
COPY packages ./packages
RUN bun run check && bun run build

FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS runtime
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production HOST=0.0.0.0

FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS agent
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/agent/package.json ./packages/agent/package.json
COPY --from=build --chown=node:node /app/packages/agent/node_modules ./packages/agent/node_modules
COPY --from=build --chown=node:node /app/packages/agent/dist ./packages/agent/dist
COPY --from=build --chown=node:node /app/packages/agent/src ./packages/agent/src
RUN mkdir /data && chown node:node /data
USER node
WORKDIR /app/packages/agent
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4191 FLUE_DB_PATH=/data/flue.db PLAYER_DATA_DIR=/data/player
EXPOSE 4191
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://127.0.0.1:4191/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/server.mjs"]

FROM runtime AS runner
ENV PORT=4180 DATA_DIR=/data
EXPOSE 4180
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://127.0.0.1:4180/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "packages/runner/src/service.js"]

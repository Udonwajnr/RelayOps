# syntax=docker/dockerfile:1
# One build, three images: api, worker and migrate. API and worker differ only in
# their command, so they always run the same code.
#   docker build --target api --build-arg APP_VERSION=<commit> -t relayops-api backend

FROM node:22.24.0-alpine3.25 AS base
# The Prisma CLI looks for openssl to pick its engine.
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./

# Production dependencies and the Prisma CLI, which npm counts as a peer
# dependency of the Prisma client.
FROM base AS cli-dependencies
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev
COPY prisma.config.js ./
COPY prisma ./prisma
RUN node_modules/.bin/prisma generate

FROM base AS runtime-dependencies
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --omit=peer --omit=optional
COPY --from=cli-dependencies /app/node_modules/.prisma ./node_modules/.prisma

# Applies migrations as the schema owner, then exits. The only image with the
# Prisma CLI, and the only one that ever gets the owner's credentials.
FROM base AS migrate
COPY --from=cli-dependencies /app/node_modules ./node_modules
COPY prisma.config.js ./
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src
USER node
CMD ["node", "scripts/setup-database.js"]

FROM base AS runtime
# Nothing installs packages in a running container.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=runtime-dependencies /app/node_modules ./node_modules
# Only the names are needed: the startup check compares them with the database.
COPY prisma/migrations ./prisma/migrations
COPY scripts/healthcheck.js ./scripts/healthcheck.js
COPY src ./src
ARG APP_VERSION=development
ENV APP_VERSION=$APP_VERSION
# Files belong to root, so the process cannot change its own code.
USER node

FROM runtime AS worker
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 CMD ["node", "scripts/healthcheck.js", "worker"]
# node as process 1 receives SIGTERM itself; npm would not pass it on reliably.
CMD ["node", "src/worker.js"]

FROM runtime AS api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 CMD ["node", "scripts/healthcheck.js", "api"]
CMD ["node", "src/server.js"]

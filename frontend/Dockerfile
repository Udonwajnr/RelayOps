# syntax=docker/dockerfile:1
# For self-hosting. Vercel builds the frontend itself and does not use this file.
#   docker build --build-arg NEXT_PUBLIC_API_URL=https://api.example.com/api/v1 -t relayops-frontend frontend

FROM node:22.24.0-alpine3.25 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
# Includes development dependencies: Tailwind runs during the build.
RUN --mount=type=cache,target=/root/.npm npm ci
COPY next.config.mjs jsconfig.json ./
COPY public ./public
COPY src ./src
# Next.js writes this address into the browser code, so it belongs to the image
# and cannot be changed when the container starts.
ARG NEXT_PUBLIC_API_URL
# Optional: the public address for search engines, and an address for the contact page
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_CONTACT_EMAIL
RUN test -n "$NEXT_PUBLIC_API_URL" || { echo "Set --build-arg NEXT_PUBLIC_API_URL" >&2; exit 1; }
RUN --mount=type=cache,target=/app/.next/cache NEXT_OUTPUT=standalone npm run build

FROM base AS frontend
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/login').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]

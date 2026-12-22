# The production image (task 7.2).
#
#   docker build -t jobgenie .                    # the app
#   docker build --target migrate -t jobgenie-migrate .
#
# Or the whole stack, against the compose database:
#
#   docker compose --profile app up --build
#
# Three things shape it:
#
#  - `output: "standalone"` in next.config.ts. The runner gets the traced
#    server bundle and nothing else: no package manager, no source, no dev
#    dependencies. Prisma 7 has no query engine binary, so there is nothing
#    native to chase down beyond what the trace already copies (sharp, pg).
#  - Bun installs, Node runs. bun.lock is the lockfile, but the standalone
#    server.js is a Node program, and the versions are pinned to match CI.
#  - No secret is present at build time. src/env.ts is skipped with
#    SKIP_ENV_VALIDATION, and .dockerignore keeps .env out of the context,
#    because Next would otherwise copy it into the standalone output.
#    Everything is read from the container's environment at start.
#
# Migrations are a separate target, not a step in the app's entrypoint: with
# more than one replica, every container racing `migrate deploy` on start is
# how a deploy takes a lock it then waits on. Run it once, then roll the app.

ARG NODE_VERSION=26
ARG BUN_VERSION=1.3.10

FROM oven/bun:${BUN_VERSION}-slim AS bun

# ---- Dependencies ---------------------------------------------------------
FROM node:${NODE_VERSION}-trixie-slim AS deps
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

COPY package.json bun.lock ./
# postinstall runs `prisma generate`, which loads prisma.config.ts; its env()
# insists on a DATABASE_URL even though generating never connects.
COPY prisma.config.ts ./
COPY prisma ./prisma
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    bun install --frozen-lockfile

# ---- Build ----------------------------------------------------------------
FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 \
    SKIP_ENV_VALIDATION=1
RUN bun run build

# ---- Migrations (one-shot) ------------------------------------------------
# deps already holds the Prisma CLI, prisma.config.ts and the migrations.
FROM deps AS migrate
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# ---- Runtime --------------------------------------------------------------
FROM node:${NODE_VERSION}-trixie-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# The standalone server does not serve public/ or .next/static on its own;
# copied alongside it, it does. The `node` user ships with the base image.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

USER node
EXPOSE 3000

# /api/health answers 503 only when the database is unreachable; a failing
# job feed is `degraded` with a 200, so a flaky feed never restart-loops the
# container. The slim image has no curl, so Node's own fetch does the asking.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "server.js"]

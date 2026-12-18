# syntax=docker/dockerfile:1

# One image, two runtime targets: `web` (Next standalone) and `worker`.
# Rationale (README): a single build graph guarantees identical dependency
# versions for both processes and one CI build; the targets differ only in what
# they ship and the command they run.

ARG NODE_VERSION=22.16.0

# ---------------------------------------------------------------------------
# base — Node + pnpm
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Git hooks are a local-dev concern; skip the husky `prepare` script in every
# image stage. Required for `prod-deps` (pnpm install --prod), where husky — a
# devDependency — is absent and the bare `husky` command would fail the install.
ENV HUSKY=0
RUN corepack enable && corepack prepare pnpm@10.11.0 --activate
WORKDIR /app

# ---------------------------------------------------------------------------
# deps — full dependency set (for building)
# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# ---------------------------------------------------------------------------
# prod-deps — runtime-only dependencies (for the worker)
# ---------------------------------------------------------------------------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --prod --frozen-lockfile

# ---------------------------------------------------------------------------
# builder — compile the Next app (standalone output)
# ---------------------------------------------------------------------------
FROM base AS builder
ARG BUILD_SHA=dev
ENV NODE_OPTIONS=--no-deprecation
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_BUILD_SHA=${BUILD_SHA}
ENV BUILD_SHA=${BUILD_SHA}
# Dummy secret so Payload config sanitizes at build time; no DB access needed.
ENV PAYLOAD_SECRET=build-only-secret
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

# ---------------------------------------------------------------------------
# web — Next.js runtime (standalone, non-root)
# ---------------------------------------------------------------------------
FROM base AS web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# Dual-stack bind (::), not IPv4-only (0.0.0.0): the standalone server's
# middleware rewrite /→/uk self-proxies to `localhost`, which resolves to ::1
# before IPv4. On an IPv4-only bind that proxy hop ECONNRESETs and uk pages 500
# (see ADR 0009 / RENDER_SPIKE_REPORT). Healthcheck on 127.0.0.1 still works.
ENV HOSTNAME=::
# Create the media mount point owned by `node` BEFORE dropping privileges: a
# fresh named volume mounted at /data/media inherits this ownership, so the
# non-root runtime can write uploads (admin, seed, import). Without it the empty
# volume is root-owned and every upload fails with EACCES.
RUN mkdir -p /data/media && chown -R node:node /data
USER node
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
# Mount point of the image-optimizer cache (compose bind-mounts a host dir onto
# .next/cache/images, STAGE_POLISH_1). It must exist in the image, owned by node:
# Docker creates a missing mount target and its parents as root, and a root-owned
# .next/cache would stop Next writing its data cache (fetch-cache) — EACCES.
RUN mkdir -p .next/cache/images
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# ---------------------------------------------------------------------------
# worker — background process (tsx runtime, non-root)
# ---------------------------------------------------------------------------
FROM base AS worker
ENV NODE_ENV=production
ENV NODE_OPTIONS=--no-deprecation
ENV WORKER_PORT=3001
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json tsconfig.json ./
COPY --chown=node:node src ./src
# Maintenance scripts (seed, Prom import) run from the worker image on the
# server — the web standalone image has no CLI. tsx + their only runtime deps
# (pg, sharp, fast-xml-parser) are in prod-deps, so `pnpm db:seed` /
# `pnpm import:prom` work here. (docs/ with the Prom xlsx is .dockerignored and
# mounted at run time — see deploy/README.md "Наполнение сервера".)
COPY --chown=node:node scripts ./scripts
# Same media mount point, owned by node, so a fresh volume is writable by the
# non-root runtime (the Prom import run from this image writes here).
RUN mkdir -p /data/media && chown -R node:node /data
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WORKER_PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "worker"]

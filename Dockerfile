# HydroClaw in a container: the server, the web app, and the private Python environment for
# methods. Build and run with docker compose (docker-compose.yml); see docs/guide/docker.md.
#
#   docker compose up -d --build        then open http://localhost:3100
#
# Build arguments:
#   WITH_R=true      add R (Rscript) for R methods; packages install into compute/.Rlib on first use
#   NODE_VERSION     Node.js major version (default 22, as .nvmrc)

ARG NODE_VERSION=22

# ── Build: native modules and the web app ────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm AS build
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
COPY scripts/fix-node-pty.js scripts/fix-node-pty.js
# Native modules (sqlite3, better-sqlite3, bcrypt, node-pty) are compiled here rather than taken
# as prebuilt binaries: prebuilt ones can need a newer glibc than Debian bookworm's 2.36
# (sqlite3's needs 2.38) and then fail only when the server starts.
RUN npm ci --build-from-source
COPY . .
RUN npm run build && npm prune --omit=dev

# ── Runtime ──────────────────────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim
ARG WITH_R=false
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3100 \
    HOME=/home/node
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip git openssh-client ca-certificates curl tini \
 && if [ "$WITH_R" = "true" ]; then \
      apt-get install -y --no-install-recommends r-base-core r-base-dev libcurl4-openssl-dev libssl-dev libxml2-dev; \
    fi \
 && rm -rf /var/lib/apt/lists/*
# The Docker command-line client, so methods published as images can run through the host's
# Docker engine when its socket is mounted (docker-compose.containers.yml). No engine runs here.
COPY --from=docker:27-cli /usr/local/bin/docker /usr/local/bin/docker

WORKDIR /app
COPY --from=build --chown=node:node /app /app
# Fail the build, not the server's start, if a native module does not load in this image.
RUN node -e "for (const m of ['sqlite3', 'better-sqlite3', 'bcrypt', 'node-pty']) require(m); console.log('native modules load')"
# The private Python environment for methods (compute/.venv), built now so the first step does
# not wait for it; packages a method adds later install into the same environment.
RUN su node -c "node scripts/setup-python-env.js" \
 && mkdir -p /home/node/HydroClaw /home/node/.hydroclaw /app/compute/.Rlib \
 && chown -R node:node /home/node /app/compute

USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3100/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/index.js"]

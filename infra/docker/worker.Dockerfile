FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# Install Python, yt-dlp, yt-dlp-ejs, and FFmpeg for isolated media workers
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    python-is-python3 \
    ca-certificates \
    curl \
  && python3 -m pip install --no-cache-dir --break-system-packages yt-dlp yt-dlp-ejs \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/database/package.json ./packages/database/
COPY packages/auth/package.json ./packages/auth/
COPY packages/queue/package.json ./packages/queue/
COPY packages/storage/package.json ./packages/storage/
COPY packages/media/package.json ./packages/media/
COPY packages/observability/package.json ./packages/observability/
COPY apps/api/package.json ./apps/api/
COPY apps/worker/package.json ./apps/worker/
COPY apps/web/package.json ./apps/web/

RUN npm ci --omit=dev --ignore-scripts

COPY packages ./packages
COPY server ./server
COPY apps/worker ./apps/worker

RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser \
  && mkdir -p /tmp/spodown-worker && chown -R appuser:appgroup /app /tmp/spodown-worker

USER appuser

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${WORKER_HEALTH_PORT:-3001}/health || exit 1

CMD ["node", "apps/worker/src/index.js"]

FROM node:22-bookworm-slim

WORKDIR /app

# Install Python, yt-dlp, yt-dlp-ejs, and FFmpeg for public single-service audio downloading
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

RUN npm ci --ignore-scripts

COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/web ./apps/web
COPY server ./server
COPY public ./public

RUN npm run build:web && npm prune --omit=dev --ignore-scripts

RUN groupadd --system appgroup && useradd --system --gid appgroup appuser \
  && mkdir -p /app/downloads /app/data \
  && chown -R appuser:appgroup /app

USER appuser

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV PYTHON_BIN=python3
ENV PUBLIC_MODE=true
ENV LOCAL_DESKTOP_MODE=false
ENV AUTO_CLEANUP_HOURS=12
ENV CORS_ORIGIN=https://spodown-two.vercel.app
ENV ALLOW_VERCEL_PREVIEWS=true

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT:-3000}/api/v2/health/ready || exit 1

CMD ["node", "server/index.js"]

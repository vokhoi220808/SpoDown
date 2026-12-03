FROM node:22-bookworm-slim AS base
WORKDIR /app

# Install Python + yt-dlp + yt-dlp-ejs until Phase 3 isolates media tools into worker.Dockerfile
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip ffmpeg ca-certificates \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp yt-dlp-ejs \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci --omit=dev --ignore-scripts

COPY packages/ ./packages/
COPY apps/api/ ./apps/api/
COPY server/ ./server/
COPY public/ ./public/

RUN groupadd --system appgroup && useradd --system --gid appgroup appuser \
  && mkdir -p /app/downloads /app/data \
  && chown -R appuser:appgroup /app

USER appuser
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
EXPOSE 3000

CMD ["npm", "run", "start:api"]

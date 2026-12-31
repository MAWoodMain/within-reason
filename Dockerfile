# syntax=docker/dockerfile:1.7

# ==============================================================================
# Stage 1: Build patched RecoilEngine 2026.09.03 spring-dedicated
# ==============================================================================
FROM ubuntu:24.04 AS engine-builder

ARG RECOIL_TAG=2026.09.03
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    cmake \
    g++ \
    git \
    libcurl4-openssl-dev \
    libdevil-dev \
    libfontconfig1-dev \
    libfreetype-dev \
    libglew-dev \
    libjsoncpp-dev \
    liblzma-dev \
    libminizip-dev \
    libogg-dev \
    libopenal-dev \
    libsdl2-dev \
    libunwind-dev \
    libvorbis-dev \
    ninja-build \
    p7zip-full \
    pkg-config \
    python3 \
    zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
RUN git clone \
    --depth 1 \
    --branch "${RECOIL_TAG}" \
    --recurse-submodules \
    --shallow-submodules \
    https://github.com/beyond-all-reason/RecoilEngine.git \
    /src/RecoilEngine \
    && git -C /src/RecoilEngine fetch --depth 1 origin "refs/tags/${RECOIL_TAG}:refs/tags/${RECOIL_TAG}" || true

COPY engine-patch/patches /src/patches
RUN git -C /src/RecoilEngine config user.name "within-reason-builder" \
    && git -C /src/RecoilEngine config user.email "builder@within-reason.local" \
    && git -C /src/RecoilEngine am --3way /src/patches/*.patch

RUN cmake -S /src/RecoilEngine -B /build \
    -G Ninja \
    -DCMAKE_BUILD_TYPE=RELWITHDEBINFO \
    -DBUILD_spring-legacy=OFF \
    -DBUILD_spring-headless=OFF \
    -DBUILD_spring-dedicated=ON \
    -DAI_TYPES=NONE \
    -DBUILD_TESTING=OFF \
    -DNO_SOUND=ON \
    && cmake --build /build --target engine-dedicated -j "$(nproc)" \
    && strip /build/spring-dedicated \
    && /build/spring-dedicated --sync-version

# ==============================================================================
# Stage 2: Fetch stock RecoilEngine 2026.09.03 runtime (spring-headless, pr-downloader, BARb)
# ==============================================================================
FROM ubuntu:24.04 AS recoil-stock

ARG RECOIL_TAG=2026.09.03
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    p7zip-full \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p "/opt/bar-engine/recoil_${RECOIL_TAG}" \
    && curl -fsSL \
      "https://github.com/beyond-all-reason/RecoilEngine/releases/download/${RECOIL_TAG}/recoil_${RECOIL_TAG}_amd64-linux.7z" \
      -o /tmp/recoil.7z \
    && 7z x /tmp/recoil.7z -o"/opt/bar-engine/recoil_${RECOIL_TAG}" -y >/dev/null \
    && rm -f /tmp/recoil.7z \
      "/opt/bar-engine/recoil_${RECOIL_TAG}/spring" \
      "/opt/bar-engine/recoil_${RECOIL_TAG}/spring-dedicated" \
    && chmod +x \
      "/opt/bar-engine/recoil_${RECOIL_TAG}/spring-headless" \
      "/opt/bar-engine/recoil_${RECOIL_TAG}/pr-downloader"

# ==============================================================================
# Stage 3: Cross-compile Windows & Linux Go launcher binaries
# ==============================================================================
FROM golang:1.22-bookworm AS launcher-builder

WORKDIR /src/launcher
COPY launcher/go.mod ./
COPY launcher/cmd ./cmd
COPY launcher/internal ./internal

RUN mkdir -p /out \
    && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" \
      -o /out/within-reason-launcher-linux-amd64 ./cmd/within-reason-launcher \
    && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" \
      -o /out/within-reason-launcher-windows-amd64.exe ./cmd/within-reason-launcher

# ==============================================================================
# Stage 4: Build Node/TypeScript shared + server + Vite web UI
# ==============================================================================
FROM node:26-bookworm-slim AS node-builder

WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY shared/package.json shared/tsconfig.json ./shared/
COPY server/package.json server/tsconfig.json ./server/
COPY web/package.json web/tsconfig.json web/vite.config.ts ./web/

RUN npm ci

COPY CHANGELOG.md ./CHANGELOG.md
COPY shared/src ./shared/src
COPY server/src ./server/src
COPY web/index.html web/code-signing.html ./web/
COPY desktop/package.json ./desktop/package.json
COPY web/public ./web/public
COPY web/src ./web/src
COPY maps/last-toll/*.webp ./maps/last-toll/
COPY mutators/units ./mutators/units
COPY mutators/tower-defense/sounds/skyfair ./mutators/tower-defense/sounds/skyfair
COPY mutators/glasswake/unitpics ./mutators/glasswake/unitpics
COPY mutators/glasswake/language/en ./mutators/glasswake/language/en

ARG GIT_SHA=master
ARG VITE_DESKTOP_DOWNLOAD_URL=
ENV VITE_GIT_SHA=${GIT_SHA}

RUN npm run build \
    && npm prune --omit=dev

# ==============================================================================
# Stage 5: Production runtime image (Ubuntu 24.04 + Node 26 + Recoil + Launcher)
# ==============================================================================
FROM ubuntu:24.04 AS runtime

ARG RECOIL_TAG=2026.09.03
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    libatomic1 \
    libcurl4t64 \
    libgcc-s1 \
    libjsoncpp25 \
    liblzma5 \
    libminizip1t64 \
    libstdc++6 \
    libunwind8 \
    zlib1g \
    && rm -rf /var/lib/apt/lists/*

# Copy Node 26 runtime binary from official node:26-bookworm-slim stage
COPY --from=node-builder /usr/local/bin/node /usr/local/bin/node

WORKDIR /app

COPY --from=node-builder /app/package.json ./package.json
COPY --from=node-builder /app/node_modules ./node_modules
COPY --from=node-builder /app/shared/package.json ./shared/package.json
COPY --from=node-builder /app/shared/dist ./shared/dist
COPY --from=node-builder /app/server/package.json ./server/package.json
COPY --from=node-builder /app/server/dist ./server/dist
COPY --from=node-builder /app/web/dist ./web/dist

COPY ai-worker/LuaUI/Widgets/within_reason_ai_worker.lua ./ai-worker/LuaUI/Widgets/within_reason_ai_worker.lua
COPY mutators ./mutators
COPY maps/whaletail-pier/*.sd7 ./maps/whaletail-pier/
COPY maps/last-toll/*.sd7 ./maps/last-toll/
COPY --from=engine-builder /build/spring-dedicated ./engine-patch/build/spring-dedicated
COPY --from=launcher-builder /out/ ./launcher/dist/
COPY --from=recoil-stock /opt/bar-engine /opt/bar-engine

RUN mkdir -p /data/cache/demos /data/match-archive \
    && chmod +x /app/engine-patch/build/spring-dedicated \
    && node --version \
    && node -e "import('/app/server/dist/src/index.js').then((m) => { if (typeof m.createServerApp !== 'function') process.exit(1); console.log('SERVER_IMPORT_OK'); })" \
    && /app/engine-patch/build/spring-dedicated --sync-version

ENV NODE_ENV=production \
    PORT=8453 \
    BAR_HOST_PORT=8452 \
    TRUST_PROXY=1 \
    BAR_DATA_DIR=/data/cache \
    WITHIN_REASON_CACHE_DIR=/data/cache \
    BAR_ENGINE_DIR=/opt/bar-engine/recoil_2026.09.03 \
    BAR_ENGINES_ROOT=/opt/bar-engine \
    BAR_DEDICATED_BIN=/app/engine-patch/build/spring-dedicated \
    BAR_HEADLESS_BIN=/opt/bar-engine/recoil_2026.09.03/spring-headless \
    BAR_PR_DOWNLOADER_BIN=/opt/bar-engine/recoil_2026.09.03/pr-downloader

ARG GIT_SHA=master
ENV GIT_SHA=${GIT_SHA}

LABEL wr.rollout="1" wr.services="1"
COPY deploy/releases /app/deploy/releases

VOLUME ["/data"]

EXPOSE 8453/tcp 8452/udp

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

LABEL org.opencontainers.image.title="within-reason" \
      org.opencontainers.image.description="Within Reason — Beyond All Reason Custom Lobby, Mutators & Replay-Resume Server" \
      org.opencontainers.image.source="https://github.com/MAWoodMain/within-reason"

CMD ["node", "/app/server/dist/src/index.js"]
LABEL wr.standby="1"

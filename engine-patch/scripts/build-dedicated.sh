#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENGINE_DIR="${REPO_ROOT}/engine-patch/RecoilEngine"
BUILD_ROOT="${REPO_ROOT}/engine-patch/build"
CMAKE_BUILD_DIR="${BUILD_ROOT}/cmake"
OUT_BIN="${BUILD_ROOT}/spring-dedicated"

if [[ ! -d "${ENGINE_DIR}/.git" ]]; then
  echo "ERROR: RecoilEngine not found at ${ENGINE_DIR}. Run setup-recoil.sh first." >&2
  exit 1
fi

mkdir -p "${CMAKE_BUILD_DIR}"

cmake -S "${ENGINE_DIR}" -B "${CMAKE_BUILD_DIR}" \
  -G Ninja \
  -DCMAKE_BUILD_TYPE=RELWITHDEBINFO \
  -DBUILD_spring-legacy=OFF \
  -DBUILD_spring-headless=OFF \
  -DBUILD_spring-dedicated=ON \
  -DAI_TYPES=NONE \
  -DBUILD_TESTING=OFF \
  -DNO_SOUND=ON

JOBS="$(nproc 2>/dev/null || echo 4)"
cmake --build "${CMAKE_BUILD_DIR}" --target engine-dedicated -j "${JOBS}"

cp -f "${CMAKE_BUILD_DIR}/spring-dedicated" "${OUT_BIN}"
chmod +x "${OUT_BIN}"

echo "Built ${OUT_BIN}"
"${OUT_BIN}" --sync-version

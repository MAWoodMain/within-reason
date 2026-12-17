#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENGINE_DIR="${REPO_ROOT}/engine-patch/RecoilEngine"
RECOIL_REPO="https://github.com/beyond-all-reason/RecoilEngine.git"
RECOIL_TAG="2026.09.03"

# Check required host build tools up front
missing_tools=()
for tool in git cmake ninja g++ python3; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    missing_tools+=("${tool}")
  fi
done
if (( ${#missing_tools[@]} > 0 )); then
  echo "ERROR: Missing required build tools: ${missing_tools[*]}" >&2
  exit 1
fi

if [[ -d "${ENGINE_DIR}/.git" ]]; then
  echo "RecoilEngine already cloned at ${ENGINE_DIR}"
else
  mkdir -p "$(dirname "${ENGINE_DIR}")"
  echo "Cloning RecoilEngine tag ${RECOIL_TAG} into ${ENGINE_DIR}..."
  git clone \
    --depth 1 \
    --branch "${RECOIL_TAG}" \
    --recurse-submodules \
    --shallow-submodules \
    "${RECOIL_REPO}" \
    "${ENGINE_DIR}"
fi

# Ensure the exact tag ref exists locally for CMake version detection
if ! git -C "${ENGINE_DIR}" rev-parse --verify "refs/tags/${RECOIL_TAG}" >/dev/null 2>&1; then
  git -C "${ENGINE_DIR}" fetch --depth 1 origin "refs/tags/${RECOIL_TAG}:refs/tags/${RECOIL_TAG}"
fi

echo "RecoilEngine checkout at: $(git -C "${ENGINE_DIR}" describe --tags --always)"

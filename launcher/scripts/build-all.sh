#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LAUNCHER_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DIST_DIR="${LAUNCHER_DIR}/dist"

mkdir -p "${DIST_DIR}"

LINUX_OUT="${DIST_DIR}/within-reason-launcher-linux-amd64"
WINDOWS_OUT="${DIST_DIR}/within-reason-launcher-windows-amd64.exe"

echo "[build-all] Building Linux amd64 binary..."
(
  cd "${LAUNCHER_DIR}"
  CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build \
    -trimpath \
    -ldflags="-s -w" \
    -o "${LINUX_OUT}" \
    ./cmd/within-reason-launcher
)

echo "[build-all] Building Windows amd64 binary..."
(
  cd "${LAUNCHER_DIR}"
  CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build \
    -trimpath \
    -ldflags="-s -w" \
    -o "${WINDOWS_OUT}" \
    ./cmd/within-reason-launcher
)

echo "[build-all] Verifying compiled artifacts..."
LINUX_FILE_OUT="$(file "${LINUX_OUT}")"
WINDOWS_FILE_OUT="$(file "${WINDOWS_OUT}")"

echo "  ${LINUX_FILE_OUT}"
echo "  ${WINDOWS_FILE_OUT}"

if [[ "${LINUX_FILE_OUT}" != *"ELF 64-bit"* || "${LINUX_FILE_OUT}" != *"x86-64"* ]]; then
  echo "ERROR: Linux binary failed ELF 64-bit x86-64 verification: ${LINUX_FILE_OUT}" >&2
  exit 1
fi

if [[ "${WINDOWS_FILE_OUT}" != *"PE32+"* || "${WINDOWS_FILE_OUT}" != *"x86-64"* || "${WINDOWS_FILE_OUT}" != *"Windows"* ]]; then
  echo "ERROR: Windows binary failed PE32+ x86-64 Windows verification: ${WINDOWS_FILE_OUT}" >&2
  exit 1
fi

ls -lh "${LINUX_OUT}" "${WINDOWS_OUT}"
echo "[build-all] Cross-compilation succeeded."

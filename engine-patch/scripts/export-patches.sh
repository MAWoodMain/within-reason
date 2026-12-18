#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENGINE_DIR="${REPO_ROOT}/engine-patch/RecoilEngine"
PATCHES_DIR="${REPO_ROOT}/engine-patch/patches"
BASE_TAG="2026.09.03"

if [[ ! -d "${ENGINE_DIR}/.git" ]]; then
  echo "ERROR: RecoilEngine not found at ${ENGINE_DIR}. Run setup-recoil.sh first." >&2
  exit 1
fi

mkdir -p "${PATCHES_DIR}"
rm -f "${PATCHES_DIR}"/*.patch

COMMIT_COUNT="$(git -C "${ENGINE_DIR}" rev-list --count "${BASE_TAG}..HEAD")"
if [[ "${COMMIT_COUNT}" -eq 0 ]]; then
  echo "No commits ahead of ${BASE_TAG}; ${PATCHES_DIR} is clean."
  exit 0
fi

git -C "${ENGINE_DIR}" format-patch -o "${PATCHES_DIR}" "${BASE_TAG}..HEAD"
echo "Exported ${COMMIT_COUNT} patch(es) to ${PATCHES_DIR}"

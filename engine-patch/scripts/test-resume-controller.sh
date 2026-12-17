#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENGINE_DIR="${REPO_ROOT}/engine-patch/RecoilEngine"
BUILD_ROOT="${REPO_ROOT}/engine-patch/build"
OUT_BIN="${BUILD_ROOT}/test_resume_controller"

mkdir -p "${BUILD_ROOT}"

CXX="${CXX:-g++}"
"${CXX}" -std=c++20 -O2 -Wall -Wextra -Werror \
  -DCATCH_AMALGAMATED_CUSTOM_MAIN \
  -I"${ENGINE_DIR}/rts" \
  -I"${ENGINE_DIR}/tools/pr-downloader/src/lib/jsoncpp/include" \
  -I"${ENGINE_DIR}/test/lib/catch2" \
  "${ENGINE_DIR}/test/engine/Net/testResumeController.cpp" \
  "${ENGINE_DIR}/rts/Net/ResumeController.cpp" \
  "${ENGINE_DIR}/tools/pr-downloader/src/lib/jsoncpp/src/lib_json/json_reader.cpp" \
  "${ENGINE_DIR}/tools/pr-downloader/src/lib/jsoncpp/src/lib_json/json_value.cpp" \
  "${ENGINE_DIR}/tools/pr-downloader/src/lib/jsoncpp/src/lib_json/json_writer.cpp" \
  "${ENGINE_DIR}/test/lib/catch2/catch_amalgamated.cpp" \
  "${ENGINE_DIR}/test/lib/catch2/catch_main.cpp" \
  -o "${OUT_BIN}"

"${OUT_BIN}" "$@"

#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

HTTP_PORT="${PORT:-3000}"
UDP_PORT="${BAR_HOST_PORT:-8452}"
HOST_IP="${BAR_HOST_IP:-}"
HOST_SECRET="${WITHIN_REASON_HOST_SECRET:-${BAR_RESUME_HOST_SECRET:-}}"
BAR_DATA="${BAR_DATA_DIR:-}"
SECRET_FILE="${HOME}/.within-reason/host-secret"

usage() {
  cat <<EOF
Usage: bash scripts/start-host.sh [options]

Options:
  --host-ip <ip-or-ddns>   Public or LAN IP friends will connect to for UDP game traffic
                           (defaults to detected LAN IP; use 127.0.0.1 for local-only testing)
  --port <port>            HTTP/WebSocket lobby port (default: 3000)
  --udp-port <port>        Recoil spring-dedicated UDP port (default: 8452)
  --secret <secret>        Host secret for creating rooms (default: persisted in ~/.within-reason/host-secret)
  --bar-dir <path>         Read-only BAR data dir override (auto-detected if omitted)
  -h, --help               Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host-ip)   HOST_IP="$2"; shift 2 ;;
    --port)      HTTP_PORT="$2"; shift 2 ;;
    --udp-port)  UDP_PORT="$2"; shift 2 ;;
    --secret)    HOST_SECRET="$2"; shift 2 ;;
    --bar-dir)   BAR_DATA="$2"; shift 2 ;;
    -h|--help)   usage; exit 0 ;;
    *)           echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

DEDICATED_BIN="${BAR_DEDICATED_BIN:-${REPO_ROOT}/engine-patch/build/spring-dedicated}"
if [[ ! -x "${DEDICATED_BIN}" ]]; then
  echo "ERROR: Patched spring-dedicated binary not found at ${DEDICATED_BIN}" >&2
  echo "Run: bash engine-patch/scripts/setup-recoil.sh && bash engine-patch/scripts/build-dedicated.sh" >&2
  exit 1
fi

if [[ ! -f "${REPO_ROOT}/server/dist/src/index.js" || ! -f "${REPO_ROOT}/web/dist/index.html" ]]; then
  echo "[start-host] Building server + Web UI..."
  (cd "${REPO_ROOT}" && npm run build)
fi

if [[ ! -f "${REPO_ROOT}/launcher/dist/within-reason-launcher-windows-amd64.exe" || ! -f "${REPO_ROOT}/launcher/dist/within-reason-launcher-linux-amd64" ]]; then
  echo "[start-host] Building Windows & Linux launcher binaries..."
  (cd "${REPO_ROOT}" && bash launcher/scripts/build-all.sh)
fi

if [[ -z "${HOST_IP}" ]]; then
  HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  HOST_IP="${HOST_IP:-127.0.0.1}"
fi

if [[ -z "${HOST_SECRET}" ]]; then
  mkdir -p "$(dirname "${SECRET_FILE}")"
  if [[ -f "${SECRET_FILE}" ]]; then
    HOST_SECRET="$(tr -d '\r\n' < "${SECRET_FILE}")"
  fi
  if [[ -z "${HOST_SECRET}" ]]; then
    HOST_SECRET="$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")"
    (umask 077 && printf '%s\n' "${HOST_SECRET}" > "${SECRET_FILE}")
    echo "[start-host] Generated persistent host secret in ${SECRET_FILE}"
  fi
fi

if [[ -z "${BAR_DATA}" ]]; then
  for candidate in \
    "${HOME}/.var/app/info.beyondallreason.bar/data" \
    "${HOME}/.local/state/Beyond All Reason"; do
    if [[ -d "${candidate}/engine" ]]; then
      BAR_DATA="${candidate}"
      break
    fi
  done
fi

echo "================================================================"
echo "  Within Reason Host"
echo "================================================================"
echo "  Lobby URL (local):   http://localhost:${HTTP_PORT}"
echo "  Lobby URL (friends): http://${HOST_IP}:${HTTP_PORT}"
echo "  Host Secret:         ${HOST_SECRET}"
echo "  Game UDP Target:     ${HOST_IP}:${UDP_PORT}"
echo "  BAR Data (read-only): ${BAR_DATA:-<auto-detect>}"
echo "  Router Port-Forward: TCP ${HTTP_PORT} + UDP ${UDP_PORT}"
echo "  Launcher Downloads:  http://${HOST_IP}:${HTTP_PORT}/downloads/within-reason-launcher-windows-amd64.exe"
echo "================================================================"

export PORT="${HTTP_PORT}"
export BAR_HOST_PORT="${UDP_PORT}"
export BAR_HOST_IP="${HOST_IP}"
export WITHIN_REASON_HOST_SECRET="${HOST_SECRET}"
export BAR_DEDICATED_BIN="${DEDICATED_BIN}"
if [[ -n "${BAR_DATA}" ]]; then
  export BAR_DATA_DIR="${BAR_DATA}"
fi

cd "${REPO_ROOT}"
exec node server/dist/src/index.js

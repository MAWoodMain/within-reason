# Runs only in an isolated, disposable copy of the official image. No host
# data, network, published ports or production credentials are supplied.
set -eu
export WITHIN_REASON_EMAIL_PROVIDER=smtp SMTP_HOST=localhost WITHIN_REASON_EMAIL_FROM=preflight@example.com
mkdir -p /data/cache /data/match-archive
export WITHIN_REASON_ADMIN_TOKEN="$(cat /proc/sys/kernel/random/uuid)"
test -n "$WITHIN_REASON_ADMIN_TOKEN"
node /app/server/dist/src/index.js >/dev/null 2>&1 &
pid=$!
while kill -0 "$pid" 2>/dev/null; do
  if curl --max-time 3 -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    exit 0
  fi
  sleep 2
done
exit 1

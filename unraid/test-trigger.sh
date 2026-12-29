#!/bin/bash
# Exercise the webGUI POST handler with PHP CLI, private state and a mock worker.
set -euo pipefail
php=$(command -v "${PHP:-php}") || { echo 'Set PHP to a PHP CLI executable.' >&2; exit 1; }
php=$(realpath "$php")
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
sed -e 's|/var/local/emhttp/|./|g' \
    -e 's|/var/run/within-reason-updater|.|g' \
    -e 's|/boot/config/plugins/within-reason-updater/|./|g' \
    -e 's|/usr/local/lib/within-reason-updater/|./|g' \
    "$(dirname "$0")/trigger.php" > "$root/trigger.php"
cd "$root"
cat > request.php <<'PHP'
<?php
// Unraid's webGUI verifies and consumes csrf_token before dispatching the POST.
$_SERVER['REQUEST_METHOD'] = $argv[1];
$_POST = ['key' => $argv[2], 'name' => 'untrusted', 'image' => 'untrusted'];
if (isset($argv[3])) $_POST['wr_token'] = $argv[3];
register_shutdown_function(static fn() => file_put_contents('status', (string)http_response_code()));
require 'trigger.php';
PHP
cat > instance <<'MOCK'
#!/bin/bash
printf '%s\n' "$@" > "args.$1"
echo "$1" >> calls
MOCK

request() {
    local expected=$1
    shift
    : > status
    "$php" -n -d open_basedir="$root" request.php "$@" > response
    if [[ $(cat status) != "$expected" ]] ||
        ! jq -e --argjson code "$expected" '.ok == ($code == 202) and (.message | length > 0)' response >/dev/null; then
        echo "Expected HTTP $expected, got $(cat status)" >&2
        cat response >&2
        exit 1
    fi
}
identity() { printf '%s\n%s' "$1" "$2" | sha256sum | cut -d' ' -f1; }
row() { printf '%s\t%s\t%s\t%s\timage\n' "$1" "$2" "$3" "$4"; }
verify_start() {
    request 202 POST "$1" fixture
    for ((i=0; i<100; i++)); do
        if grep -qx "$1" calls 2>/dev/null; then break; fi
        sleep 0.02
    done
    diff -u <(printf '%s\n' "$@" check-now) "args.$1"
}

name=within-reason
image=ghcr.io/mawoodmain/within-reason:latest
key=$(identity "$name" "$image")
fork=registry.example.com/dev/game:test
forkKey=$(identity staging "$fork")
cfg=within-reason-updater.cfg
echo 'MODE="auto"' > "$cfg"
row "$key" "$name" "$image" running > inventory
printf 'mdState="STARTED"\ncsrf_token="fixture"\n' > var.ini

request 405 GET "$key" fixture
request 403 POST "$key"
request 403 POST "$key" wrong
request 400 POST '../invalid' fixture
request 404 POST "$forkKey" fixture
sed -i s/STARTED/STOPPED/ var.ini
request 409 POST "$key" fixture
sed -i s/STOPPED/STARTED/ var.ini
for state in stopped pinned compose; do
    row "$key" "$name" "$image" "$state" > inventory
    request 409 POST "$key" fixture
done
row "$key" "$name" "$fork" running > inventory
request 409 POST "$key" fixture
row "$key" "$name" "$image" running > inventory
row "$forkKey" staging "$fork" running >> inventory
request 409 POST "$forkKey" fixture # Fork cannot inherit the original policy.
echo 'MODE="paused"' > "$cfg"
request 409 POST "$key" fixture
echo 'MODE="auto"' > "$cfg"
mkdir "$key"
exec 9>"$key/lock"
flock -n 9
request 409 POST "$key" fixture
exec 9>&-
[[ ! -e calls ]]

verify_start "$key" "$name" "$image"
echo "MODE_$forkKey=monitor" >> "$cfg"
verify_start "$forkKey" staging "$fork"
[[ $(wc -l < calls) -eq 2 ]]
echo 'Manual trigger guards, lock and exact worker arguments passed.'

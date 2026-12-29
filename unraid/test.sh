#!/bin/bash
# Simulate Unraid and Docker, including an actual generated container request.
set -eu
cd "$(dirname "$0")"
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export root
export PATH="$root:$PATH"
cp probe.js preflight.sh create.jq discover.jq "$root"
for file in worker instance; do
sed -e 's|/var/run/|./|g;s|/boot/config/plugins/|./|g;s|/var/local/emhttp/var.ini|./array|g;s|/usr/local/emhttp/webGui/scripts/notify|echo|g' "$file" > "$root/$file"
done
cd "$root"
echo 'mdState="STARTED"' > array
mkdir within-reason-updater
cfg=within-reason-updater/within-reason-updater.cfg
echo 'MODE="auto"' > "$cfg"
digest=$(printf '%064d' 1)
export digest
cat > docker <<'MOCK'
#!/bin/bash
echo "$*" >> actions
case "$*" in
  'run '*)
    [[ "$*" == *"--network none --read-only"* && "$*" == *"--tmpfs /data:size=64m"* && "$*" == *"sha256:$digest 480 /bin/sh -s" ]] || exit 1
    cmp - preflight.sh || exit 1
    exit "${trialFail-0}";;
  'pull '*)
    echo 'abcdef123456: Pulling fs layer'
    echo 'sentinel: private registry output'
    echo 'abcdef123456: Download complete'
    echo 'abcdef123456: Pull complete'
    exit "${pullFail-0}";;
  'container ls -aq --no-trunc') echo fixtures;;
  'container inspect fixtures') cat fixtures;;
  'container inspect '*-previous) exit 1;;
  'container inspect original'|'container inspect fork') echo '[{"Id":"original","HostConfig":{"NetworkMode":"br0","Binds":["/mnt/storage:/data"]},"Mounts":[{"Type":"bind","Destination":"/data","RW":true}],"Config":{"Labels":{},"Env":["GIT_SHA=abc","PORT=8453","EXTRA=abc"]},"NetworkSettings":{"Networks":{"br0":{"IPAMConfig":{"IPv4Address":"192.168.50.30"},"IPAddress":"192.168.50.30"}}}}]';;
  "container inspect $digest")
    jq '[{HostConfig,NetworkSettings:{Networks:(.NetworkingConfig.EndpointsConfig |
      map_values(.IPAddress=.IPAMConfig.IPv4Address))}}]' payload;;
  'image inspect -f {{index'*) echo "${next-1}";;
  'image inspect -f'*)
    if [[ -n ${capture-} ]]; then cp "$capture/status" pull-status; fi
    echo "sha256:$digest";;
  'image inspect old') echo '[{"Config":{"Env":["PORT=8453"]}}]';;
  'image inspect sha256:'*) echo '[{"Config":{"Labels":{"me.mawood.within-reason.maintenance":"1"}}}]';;
  'container inspect -f {{.Id}} {{.Image}}'*)
    if [[ $5 == staging ]]; then echo "fork old registry.local:5000/dev/bar:next 1"
    else echo "original old ghcr.io/mawoodmain/within-reason:latest ${protocol-1}"; fi;;
  'container inspect -f {{.Id}} staging') echo fork;;
  'inspect -f {{.State.Health.Status}}'*) echo healthy;;
  'container inspect -f {{.Id}}'*) echo original;;
  'inspect -f {{.Name}}'*) echo /within-reason-previous;;
  'inspect -f {{.Image}}'*) echo "sha256:$digest";;
  'exec -i '*status*) echo "${info-0 0 0 0}";;
  'exec -i '*verify*) if [[ -n ${capture-} ]]; then cp "$capture/status" verify-status; fi;;
  'exec -i '*lock*) exit "${refuse-0}";;
  'rename original within-reason') exit "${renameFail-0}";;
  'start original') exit 0;;
  'start '*) exit "${fail-0}";;
esac
MOCK
cat > curl <<'MOCK'
#!/bin/bash
# A busy Docker host can take 30 seconds just to create the container.
[[ " $* " == *" --max-time 120 "* ]] || exit 28
cat > payload
echo "{\"Id\":\"$digest\"}"
MOCK
echo 'exit 0' > sleep
chmod +x curl docker sleep
cat > fixtures <<'JSON'
[
  {"Name":"/within-reason","Config":{"Image":"ghcr.io/mawoodmain/within-reason:latest"},"State":{"Status":"running"}},
  {"Name":"/staging","Config":{"Image":"registry.local:5000/dev/bar:next","Env":["WITHIN_REASON_HOST_SECRET=sentinel"]},"State":{"Status":"running"}},
  {"Name":"/other","Config":{"Image":"postgres:17"},"State":{"Status":"running"}},
  {"Name":"/Within_ReasonDemo","Config":{"Image":"local/demo:v1"},"State":{"Status":"exited"}},
  {"Name":"/custom","Config":{"Image":"my/fork:v2","Labels":{"org.opencontainers.image.title":"Within Reason"}},"State":{"Status":"running"}},
  {"Name":"/manual","Config":{"Image":"my/server","Labels":{"me.mawood.within-reason.discover":"true"}},"State":{"Status":"running"}},
  {"Name":"/within-reason-previous","Config":{"Image":"my/within-reason"},"State":{"Status":"exited"}},
  {"Name":"/frozen","Config":{"Image":"my/within-reason@sha256:abc"},"State":{"Status":"running"}}
]
JSON
info="1 2 0 1" bash worker
inventory=within-reason-updater/inventory
[[ $(wc -l < "$inventory") == 6 ]]
if grep -Eq 'sentinel|other|previous' "$inventory"; then exit 1; fi
grep 'frozen.*pinned' "$inventory"
grep 'Within_ReasonDemo.*stopped' "$inventory"
key=$(awk '$2=="within-reason" {print $1}' "$inventory")
forkKey=$(awk '$2=="staging" {print $1}' "$inventory")
[[ -n $key && -n $forkKey && $forkKey != "$key" ]]
if grep -E 'staging|registry.local|custom|manual|frozen' actions; then exit 1; fi
state=within-reason-updater/$key
manual=(bash instance "$key" within-reason ghcr.io/mawoodmain/within-reason:latest check-now)
# Only a manual check bypasses the last pull timestamp. Busy lobbies stay online.
info="1 2 0 1" bash worker
[[ $(grep -c '^pull ' actions) == 1 ]]
info="1 2 0 1" capture=$state "${manual[@]}"
[[ $(grep -c '^pull ' actions) == 2 ]]
mapfile -t pull < pull-status
[[ ${pull[3]} == pull && ${pull[4]} -gt 0 && ${pull[5]} == 900 && -n ${pull[6]} ]]
[[ ${pull[7]} -ge ${pull[4]} && ${pull[8]} == *'1 of 1'* ]]
if grep -q sentinel pull-status; then exit 1; fi
[[ $(sed -n '4p' "$state/status") == wait ]]
# Concurrent clicks never launch a second pull or override the active status.
cp "$state/status" busy-status
flock "$state/lock" "${manual[@]}"
cmp busy-status "$state/status"
[[ $(grep -c '^pull ' actions) == 2 ]]
# Docker may briefly have no normal-name container during the swap.
cp fixtures all-fixtures
jq 'map(select(.Name != "/within-reason"))' all-fixtures > fixtures
flock "$state/lock" bash worker
awk -v key="$key" '$1==key && $4=="updating" {found=1} END {exit !found}' "$inventory"
mv all-fixtures fixtures
pullFail=1 "${manual[@]}"
[[ $(sed -n '4p' "$state/status") == error ]]
if grep -q sentinel "$state/status"; then exit 1; fi
protocol=0 bash worker
if grep -q '^run ' actions; then exit 1; fi
trialFail=1 "${manual[@]}"
grep -q 'Startup test failed' "$state/status"
bash worker
[[ $(grep -c '^run ' actions) == 1 ]]
refuse=2 "${manual[@]}"
grep -q 'Server deferred maintenance' "$state/status"
refuse=124 bash worker
grep -q 'Maintenance check timed out' "$state/status"
refuse=1 bash worker
grep -q 'Maintenance request failed' "$state/status"
echo 'MODE="paused"' > "$cfg"
"${manual[@]}"
[[ $(sed -n '4p' "$state/status") == paused ]]
echo 'MODE="monitor"' > "$cfg"
"${manual[@]}"
grep -q 'Monitoring only' "$state/status"
if grep -q '^stop' actions; then exit 1; fi
echo 'MODE="auto"' > "$cfg"
before=$(date +%s)
capture=$state "${manual[@]}"
[[ $(sed -n '4p' verify-status) == verify && $(sed -n '6p' verify-status) == 180 ]]
# Even after a full create timeout, preserve the startup maintenance window.
jq -e --argjson before "$before" '
  .Env | any(startswith("WR_UPDATE_UNTIL=") and
    ((split("=")[1] | tonumber) >= ($before + 120 + 180 + 240) * 1000))' payload
jq -e '.NetworkingConfig.EndpointsConfig.br0.IPAMConfig.IPv4Address=="192.168.50.30" and .HostConfig.Binds==["/mnt/storage:/data"] and .Env[0]=="EXTRA=abc" and (.Env|length)==2' payload
grep '^rm original' actions
[[ $(grep -c '^run ' actions) == 2 ]]
[[ $(sed -n '4p' "$state/status") == success ]]
echo "original $(($(date +%s)-360)) $(date +%s)" > "within-reason-updater/$key/empty"
protocol=0 next=0 bash worker
grep 'original node - bootstrap' actions
if fail=1 bash worker; then exit 1; fi
grep '^start original' actions
grep -q 'Rolled back' "$state/status"
bash worker
grep 'quarantined' "$state/status"
: > actions
"${manual[@]}"
grep -q '^pull ' actions
grep -q 'quarantined' "$state/status"
if grep -q '^stop ' actions; then exit 1; fi
# A healthy backup under the wrong name is still an interrupted deployment.
rm within-reason-updater/quarantine
if fail=1 renameFail=1 bash worker; then exit 1; fi
grep -q 'Rollback needs attention' "$state/status"
[[ $(sed -n '4p' "$state/status") == error ]]
echo "MODE_$forkKey=monitor" >> "$cfg"
bash worker
grep 'pull registry.local:5000/dev/bar:next' actions
grep 'Monitoring only' "within-reason-updater/$forkKey/status"
if grep 'stop -t 30 fork' actions; then exit 1; fi
echo "MODE_$forkKey=auto" > "$cfg"
bash worker
grep 'rename fork staging-previous' actions
jq -e '.Image=="registry.local:5000/dev/bar:next"' payload
: > actions
sed -i 's|registry.local:5000/dev/bar:next|registry.local:5000/another/bar:next|' fixtures
bash worker
if grep -E 'pull|exec|stop' actions; then exit 1; fi

# A named static network must preserve L2 identity, aliases and mail routing.
docker container inspect original | jq '
  .[0].HostConfig |= (.NetworkMode="game-net" | .ExtraHosts=["mail.example.com:192.0.2.15"]) |
  .[0].NetworkSettings.Networks |= {"game-net":(.br0 + {
    MacAddress:"02:00:00:00:00:25", Aliases:["lobby"], NetworkID:"runtime-only"
  })}' > static
render() {
  { jq "$1" static; docker image inspect old; docker image inspect "sha256:$digest"; } |
    jq -sce --arg image test --arg until 0 -f create.jq
}
render '.' | jq -e '
  .HostConfig.NetworkMode=="game-net" and .HostConfig.ExtraHosts==["mail.example.com:192.0.2.15"] and
  (.NetworkingConfig.EndpointsConfig["game-net"] |
    .IPAMConfig.IPv4Address=="192.168.50.30" and .MacAddress=="02:00:00:00:00:25"
    and .Aliases==["lobby"] and .NetworkID==null)'
for change in 'del(.[0].NetworkSettings.Networks["game-net"].IPAMConfig)' \
  '.[0].NetworkSettings.Networks["game-net"].IPAddress="192.0.2.22"' \
  '.[0].NetworkSettings.Networks.extra={}' \
  '.[0].NetworkSettings.Networks["game-net"].MacAddress=""'; do
  if render "$change" >/dev/null; then exit 1; fi
done

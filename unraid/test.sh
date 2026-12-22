#!/bin/bash
# Simulate Unraid and Docker, including an actual generated container request.
set -eu
cd "$(dirname "$0")"
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export root
export PATH="$root:$PATH"
cp probe.js create.jq "$root"
sed -e 's|/var/run/|./|g;s|/boot/config/plugins/|./|g;s|/var/local/emhttp/var.ini|./array|g;s|/usr/local/emhttp/webGui/scripts/notify|echo|g' worker > "$root/worker"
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
  'container inspect within-reason-previous') exit 1;;
  'container inspect original') echo '[{"Id":"original","HostConfig":{"NetworkMode":"br0","Binds":["/mnt/storage:/data"]},"Mounts":[{"Type":"bind","Destination":"/data","RW":true}],"Config":{"Labels":{},"Env":["GIT_SHA=abc","PORT=8453","EXTRA=abc"]},"NetworkSettings":{"Networks":{"br0":{"IPAMConfig":{"IPv4Address":"192.168.50.30"},"IPAddress":"192.168.50.30"}}}}]';;
  'image inspect -f {{index'*) echo "${next-1}";;
  'image inspect -f'*) echo "sha256:$digest";;
  'image inspect old') echo '[{"Config":{"Env":["PORT=8453"]}}]';;
  'image inspect sha256:'*) echo '[{"Config":{"Labels":{"me.mawood.within-reason.maintenance":"1"}}}]';;
  'inspect -f {{.Id}} {{.Image}}'*) echo "original old ghcr.io/mawoodmain/within-reason:latest ${protocol-1}";;
  'inspect -f {{.State.Health.Status}}'*) echo healthy;;
  'inspect -f {{.Id}}'*) echo original;;
  'inspect -f {{.Name}}'*) echo /within-reason-previous;;
  'inspect -f {{.Image}}'*) echo "sha256:$digest";;
  'exec -i '*status*) echo "${info-0 0 0 0}";;
  'exec -i '*lock*) exit "${refuse-0}";;
  'start original') exit 0;;
  'start '*) exit "${fail-0}";;
esac
MOCK
cat > curl <<'MOCK'
#!/bin/bash
cat > payload
echo "{\"Id\":\"$digest\"}"
MOCK
echo 'exit 0' > sleep
chmod +x curl docker sleep
info="1 2 0 1" bash worker
protocol=0 bash worker
refuse=2 bash worker
echo 'MODE="monitor"' > "$cfg"
bash worker
if grep -q '^stop' actions; then exit 1; fi
echo 'MODE="auto"' > "$cfg"
bash worker
jq -e '.NetworkingConfig.EndpointsConfig.br0.IPAMConfig.IPv4Address=="192.168.50.30" and .HostConfig.Binds==["/mnt/storage:/data"] and .Env[0]=="EXTRA=abc" and (.Env|length)==2' payload
grep '^rm original' actions
echo "original $(($(date +%s)-360)) $(date +%s)" > within-reason-updater/empty
protocol=0 next=0 bash worker
grep 'original node - bootstrap' actions
if fail=1 bash worker; then exit 1; fi
grep '^start original' actions
bash worker
grep 'quarantined' within-reason-updater/status

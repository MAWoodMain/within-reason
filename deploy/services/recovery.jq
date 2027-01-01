# Apply to the controller stack with a pinned image, a private vault and a
# separate status directory. The worker sees no Docker socket or network.
def mount($service;$dest):
  [.services[$service].volumes[] | split(":") | select(.[1]==$dest) | .[0]]
  | if length==1 and (.[0]|startswith("/")) then .[0] else error("Missing required mount") end;
mount("lobby";"/data") as $db | mount("monitor";"/data") as $mon | mount("mailer";"/config") as $mail |
if ($image|test("^ghcr.io/mawoodmain/within-reason@sha256:[a-f0-9]{64}$")|not)
  or ([$vault,$status,$releases]|any((startswith("/")|not) or contains(":")))
  or $vault==$status or $vault==$releases then error("Check recovery paths and pinned digest") else . end |
.services.monitor.image=$image |
.services.monitor.environment.WR_RECOVERY="1" |
.services.monitor.volumes |= (map(select(split(":")[1]!="/recovery")) + [($status+":/recovery:ro")]) |
.services.recovery={
  image:$image, container_name:"wr-game-recovery", restart:"unless-stopped", init:true,
  network_mode:"none", read_only:true, cap_drop:["ALL"], security_opt:["no-new-privileges:true"],
  cpus:1,mem_limit:"512m",tmpfs:["/tmp:size=32m","/data:size=1m"],
  command:["node","/app/server/dist/src/services/recovery.js"],
  volumes:[($db+":/source/lobby:ro"),($mon+":/source/monitor:ro"),($releases+":/source/controller:ro"),
    ($mail+":/source/mail:ro"),($vault+":/vault"),($status+":/status")],
  healthcheck:{interval:"30s",timeout:"5s",retries:3,start_period:"120s",
    test:["CMD","node","-e","process.exit(Date.now()-JSON.parse(require('fs').readFileSync('/status/status.json')).heartbeat>180000?1:0)"]}
}

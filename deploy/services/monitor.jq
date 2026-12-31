# Add or refresh the pinned diagnostics service in a private split project.
if .services.lobby.network_mode!="service:edge" or .services.lobby.environment.WR_GATEWAY!="1"
   or ($image | test("^ghcr.io/mawoodmain/within-reason@sha256:[a-f0-9]{64}$") | not)
then error("Check split stack and monitor digest") else . end |
.services.monitor = {
  container_name:"wr-game-monitor", image:$image, init:true, restart:"unless-stopped",
  network_mode:"service:edge", read_only:true, security_opt:["no-new-privileges:true"],
  cap_drop:["ALL"], command:["node","/app/server/dist/src/services/monitor.js"],
  volumes:[($data+"/monitor-feed:/feed:ro"),($releases+"/telemetry:/collector:ro"),($data+"/monitor:/data")],
  healthcheck:{interval:"15s",timeout:"4s",retries:3,start_period:"15s",
    test:["CMD","curl","-fsS","-o","/dev/null","http://127.0.0.1:18455/ready"]}
}

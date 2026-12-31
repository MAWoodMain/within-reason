# Apply after monitor.jq. The private config directory holds only mail.json.
if .services.monitor.container_name != "wr-game-monitor" then error("Install monitor first") else . end |
.services.mailer = {
  container_name:"wr-game-mailer", image:.services.monitor.image, init:true, restart:"unless-stopped",
  network_mode:"service:edge", read_only:true, security_opt:["no-new-privileges:true"],
  tmpfs:["/data:size=1m"],cap_drop:["ALL"],command:["node","/app/server/dist/src/services/mailer.js"],
  volumes:[($data+"/monitor/delivery:/queue"),($data+"/monitor-feed-mail:/targets:ro"),($mail+":/config:ro")],
  healthcheck:{interval:"20s",timeout:"5s",retries:3,start_period:"20s",
    test:["CMD","node","-e","if(Date.now()-Number(require('fs').readFileSync('/queue/heartbeat','utf8'))>90000)process.exit(1)"]}
}

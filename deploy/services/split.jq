# Render a private Phase 4 project to stdout. Redirect it to a mode 0600 file.
.services.lobby as $old |
($old.environment.PORT // "8453" | tonumber) as $public |
"/data/replay-ipc/service.sock" as $socket |
if (.services.frontend or .services.replay or .services.gateway or
    $old.network_mode != "service:edge" or $public == 18453 or $public == 18454 or
    ($old.environment.WITHIN_REASON_ARCHIVE_DIR // "/data/match-archive") != "/data/match-archive" or
    ($nginx | test("^nginx@sha256:[a-f0-9]{64}$") | not))
then error("Check service layout and gateway digest") else . end |
{restart:"unless-stopped",init:true,network_mode:"service:edge",image:$old.image,
 security_opt:["no-new-privileges:true"]} as $common |
{interval:"10s",timeout:"5s",retries:3,start_period:"10s"} as $health |
.services.lobby.environment += {PORT:"18453",WR_GATEWAY:"1",WR_REPLAY_SOCKET:$socket,WR_UPDATE_UNTIL:$until} |
.services.frontend = ($common + {
 container_name:"wr-game-frontend",environment:{PORT:"18454"},
 command:["node","/app/server/dist/src/services/frontend.js"],
 healthcheck:($health + {test:["CMD","curl","-fsS","-o","/dev/null","http://127.0.0.1:18454/index.html"]})
}) |
.services.replay = ($common + {
 container_name:"wr-game-replay",network_mode:"none",stop_grace_period:"100s",
 command:["node","/app/server/dist/src/services/replay.js"],
 environment:(($old.environment | with_entries(select(.key | test("^WITHIN_REASON_ARCHIVE_MAX_(GB|BYTES)$")))) +
   {WR_REPLAY_SOCKET:$socket,WITHIN_REASON_ARCHIVE_DIR:"/data/match-archive"}),
 volumes:[($data+"/match-archive:/data/match-archive"),($data+"/replay-ipc:/data/replay-ipc")],
 healthcheck:($health + {test:["CMD","node","--input-type=module","-e",
   "import {invoke} from '/app/server/dist/src/services/replayClient.js'; if((await invoke(process.env.WR_REPLAY_SOCKET,'health',[])).value!=='ready')process.exit(1)"]})
}) |
.services.gateway = ($common + {
 container_name:"wr-game-gateway",image:$nginx,
 volumes:[($gatewayConfig + ":/etc/nginx/nginx.conf:ro")],
 healthcheck:($health + {test:["CMD","wget","-q","-O","/dev/null",("http://127.0.0.1:"+($public|tostring)+"/_gateway/health")]})
})

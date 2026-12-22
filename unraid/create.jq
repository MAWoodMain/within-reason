# Input: docker inspect arrays, in order: live container, original and target images.
# Keep the deployment overrides, letting new image defaults (including SHA) win
# where the original container inherited them.
.[0][0] as $c | .[1][0].Config as $old | .[2][0].Config as $new |
$c.HostConfig.NetworkMode as $net |
$c.NetworkSettings.Networks[$net] as $ep |
select(($net == "br0" or $net == "host" or $net == "bridge" or $net == "default")
  and ($c.NetworkSettings.Networks | length == 1)) |
select($c.Config.Labels["com.docker.compose.project"] == null) |
select($net != "br0" or ($ep.IPAMConfig.IPv4Address == $ep.IPAddress and ($ep.IPAddress | length > 0))) |
select($c.Mounts | any(.Destination == "/data" and .Type == "bind" and .RW)) |
select($c.Mounts | all(.Type == "bind")) |
select($c.Config.Cmd == $old.Cmd and $c.Config.Entrypoint == $old.Entrypoint) |
select($new.Labels["me.mawood.within-reason.maintenance"] == "1" or
  ($old.Labels["me.mawood.within-reason.maintenance"] == null and
   $new.Labels["me.mawood.within-reason.maintenance"] == null)) |
$c.Config |
del(.Cmd,.Entrypoint,.Healthcheck,.WorkingDir,.Volumes,.MacAddress) |
if .Hostname == $c.Id[:12] then .Hostname = "" else . end |
.Env = ([.Env[] | select(startswith("WR_UPDATE_UNTIL=") or startswith("GIT_SHA=") | not)
  | . as $e | select($old.Env | index($e) == null)] + ["WR_UPDATE_UNTIL=" + $until]) |
.Labels //= {} |
.Labels |= with_entries(select(.key | startswith("org.opencontainers.image.") | not)) |
.Image = $image |
.HostConfig = $c.HostConfig |
if $net == "br0" then
  .NetworkingConfig.EndpointsConfig.br0 = ($ep | {IPAMConfig,Aliases,DriverOpts})
else . end

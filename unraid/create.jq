# Input: docker inspect arrays, in order: live container, original and target images.
# Keep the deployment overrides, letting new image defaults (including SHA) win
# where the original container inherited them.
.[0][0] as $c | .[1][0].Config as $old | .[2][0].Config as $new |
$c.HostConfig.NetworkMode as $net |
$c.NetworkSettings.Networks[$net] as $ep |
select(($c.NetworkSettings.Networks | length) == 1) |
($net != "host" and $net != "bridge" and $net != "default") as $custom |
# Require an explicit, currently allocated address on a single named network.
# A container namespace, dynamic lease or mismatched endpoint cannot be replayed.
select(($custom | not) or (
  ($net | test("^[a-zA-Z0-9][a-zA-Z0-9_.-]*$")) and $net != "none" and
  ($ep.IPAddress | length) > 0 and $ep.IPAMConfig.IPv4Address == $ep.IPAddress and
  ($net == "br0" or (($ep.MacAddress // "") | test("^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")))
)) |
select($c.Config.Labels["com.docker.compose.project"] == null) |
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
if $custom then
  .NetworkingConfig.EndpointsConfig[$net] = ($ep | {IPAMConfig,Aliases,DriverOpts,MacAddress} | with_entries(select(.value != null)))
else . end

# Only return public identifiers and predefined reasons. Never persist inspect
# output, arbitrary label values, environment variables or mount paths.
def resembles: ascii_downcase | gsub("[._ -]"; "") | contains("withinreason");
.[] |
(.Name | ltrimstr("/")) as $name |
.Config.Image as $source |
select($name | test("^[a-zA-Z0-9][a-zA-Z0-9_.-]*$")) |
select($name | endswith("-previous") | not) |
select($source | test("^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$")) |
(.Config.Labels // {}) as $labels |
[if ($source | resembles) then "image name" else empty end,
 if ($name | resembles) then "container name" else empty end,
 if ([$labels["org.opencontainers.image.title"], $labels["org.opencontainers.image.source"],
      $labels["org.opencontainers.image.description"]] | any(. // "" | resembles))
    then "image metadata" else empty end,
 if ($labels | has("me.mawood.within-reason.maintenance")) then "maintenance protocol" else empty end,
 if any(.Config.Env[]?; startswith("WITHIN_REASON_")) then "server settings" else empty end,
 if $labels["me.mawood.within-reason.discover"] == "true" then "explicit label" else empty end
] as $why |
select($why | length > 0) |
(if ($source | contains("@") or startswith("sha256:") or test("^[a-f0-9]{64}$")) then "pinned"
 elif $labels["com.docker.compose.project"] != null then "compose"
 elif .State.Status != "running" then "stopped"
 else "running" end) as $status |
[$name, $source, $status, ($why | join(", "))] | @tsv

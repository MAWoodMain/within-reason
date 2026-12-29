"""Generate a self-contained, reviewable Unraid plugin. No downloads at boot."""
from pathlib import Path
from xml.etree import ElementTree

root = Path(__file__).resolve().parent
name = "within-reason-updater"
version = "2026.12.29.3"
url = f"https://raw.githubusercontent.com/MAWoodMain/within-reason/master/unraid/{name}.plg"
ui_files = ["WithinReasonUpdater.page", "trigger.php"]
install = f"""#!/bin/bash
set -eu
base=/usr/local/lib/{name}
ui=/usr/local/emhttp/plugins/{name}
flash=/boot/config/plugins/{name}
mkdir -p "$base" "$ui" "$flash"
"""
for file in ["worker", "instance", "discover.jq", "probe.js", "create.jq", "preflight.sh", *ui_files]:
    directory = "ui" if file in ui_files else "base"
    install += f'cat > "${directory}/{file}" <<\'END_WR_FILE\'\n'
    install += (root / file).read_text() + "END_WR_FILE\n"
install += f"""if [ ! -f "$flash/{name}.cfg" ]; then
  printf 'MODE="paused"\\nIDLE="300"\\n' > "$flash/{name}.cfg"
fi
echo '* * * * * /bin/bash /usr/local/lib/{name}/worker >/dev/null 2>&1' > "$flash/{name}.cron"
# Unraid registers the plugin symlink after the install script exits.
( for i in {{1..30}}; do
    if [ -L /var/log/plugins/{name}.plg ]; then update_cron; exit; fi
    sleep 1
  done
) </dev/null >/dev/null 2>&1 &
echo 'Within Reason Updater installed. Open Settings to choose the update policy.'
"""
xml = f"""<?xml version="1.0" standalone="yes"?>
<PLUGIN name="{name}" author="MAWoodMain" version="{version}" min="7.2.0"
 launch="Settings/WithinReasonUpdater" icon="refresh" pluginURL="{url}">
<CHANGES>
## Within Reason Updater
### {version}
- Test the official image with temporary data before stopping the live server.
- Allow three minutes to validate a replacement on busy storage.
- See live progress, time limits and the next step for each server.
- Start a check immediately while keeping player and game safety checks in place.
### 2026.12.29.1
- Allow two minutes for Docker to create the replacement on busy storage before validation.
### 2026.12.28.1
- Preserve and verify static Docker network assignments. Request immediate maintenance only on empty servers.
</CHANGES>
<FILE Run="/bin/bash"><INLINE><![CDATA[
{install}]]></INLINE></FILE>
<FILE Run="/bin/bash" Method="remove"><INLINE><![CDATA[
rm -f /boot/config/plugins/{name}/{name}.cron
update_cron
rm -f /usr/local/lib/{name}/{{worker,instance,discover.jq,probe.js,create.jq,preflight.sh}}
rm -f /usr/local/emhttp/plugins/{name}/{{{','.join(ui_files)}}}
rmdir /usr/local/lib/{name} /usr/local/emhttp/plugins/{name} || true
]]></INLINE></FILE>
</PLUGIN>
"""
ElementTree.fromstring(xml)
(root / f"{name}.plg").write_text(xml)

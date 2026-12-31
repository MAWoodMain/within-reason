# Go launcher

- [internal/launch](internal/launch/) owns launch behavior, map support and profiles. [settings-profiles.json](internal/launch/settings-profiles.json) also supplies Desktop labels. Preserve existing IDs. Check [client_info.go](internal/launch/client_info.go) before changing advertised capabilities.
- [map-capabilities.json](internal/launch/map-capabilities.json) is embedded generated data. Change [shared requirements](../shared/src/clientCompatibility.ts), then run `npx tsc -b shared && node scripts/generate-map-capabilities.mjs` from the root. Commit both changes.
- Format edited Go files with `gofmt`. Run `go test ./...` inside `launcher/`. For helper protocol or profile changes, run `npm test` inside `desktop/` too. Use temporary test directories and preserve installed BAR files.

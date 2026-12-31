# Development scripts

- Keep documented CLI names and options stable. Follow the [scripts guide](README.md) for module locations. Reuse [asset discovery](verify/assets.mjs) and follow [TD scenario selection](verify/td/scenarios.mjs) for engine-free argument handling.
- Use the root npm verification commands to rebuild compiled dependencies. Before calling a verifier directly run `npm run build:server`. Keep test settings in isolated fixtures or observer archives, outside production packs.
- Put all engine output under the worktree's `.test-sandbox/`. Pass both `--isolation-dir` and `--write-dir` to headless clients. The patched dedicated server accepts only `--isolation-dir` for this purpose. Run it from that directory. Only link read-only assets.
- From the root run `npm run test:scripts` for simulation and verifier helpers. Campaign review has a separate `npm run test:campaign-review` suite. Follow the [diagnostics guide](../docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) before investigating match data.

# MOBA widget overrides

[BAR test-32279-1d0dc3b](https://github.com/beyond-all-reason/Beyond-All-Reason/tree/1d0dc3b) is the verified base for the three stock LuaUI widgets shipped with the MOBA pack. The original widget credits and GPL notices stay in each file. The [patch](overrides.patch) shows the changes to the stock UI. The [shared rules](../../../mutators/moba-rift/luaui/include/moba_widget_rules.lua) control chat placement and team visibility.

## Verify

From the repository root, run the following checks with Git and Python 3.10 or newer.

```sh
python3 scripts/moba_assets/widgets/overrides.py
npm test -- server/tests/mobaWidgetOverrides.test.ts
```

The first check reverses the patch in a temporary directory, verifies each upstream SHA-256 and reapplies the patch. The tests also exercise the widget behaviour in Lua. Both work without an installed game.

## Change a widget

Use the read-only BAR Rapid package at `packages/7f73e4132643185b0fc9d98c44b5b45c.sdp` with its adjacent pool. Set `PACKAGE` to the path of the package file.

- To verify against the installed sources, run `python3 scripts/moba_assets/widgets/overrides.py --package "$PACKAGE"`.
- After editing bundled widgets, add `--refresh` to regenerate the patch. Review the diff and run both checks.
- To regenerate the three bundled widgets from the patch, add `--rebuild`. This overwrites all three files in the repository. Save any local edits first.

For a BAR upgrade, record the new version and three original widget hashes in [overrides.py](overrides.py), replay the patch against that package and review upstream UI changes. If a hunk conflicts, port the relevant changes onto the new base in the repository and regenerate the patch. Update the version and digest here. Run the checks above and the isolated `npm run verify:moba` harness with BAR installed.

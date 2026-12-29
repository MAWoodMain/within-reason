# Field guide

Select **Field guide** beside your player name after signing in, or **Field guide ↗** beside **Copy Link** inside a room. The guide opens in a separate browser window or tab. Your room stays connected. Select the link again to bring the guide back.

In **Within Reason Desktop**, drag the guide window to another monitor and resize it to fit. When a match starts, the lobby minimizes and the guide stays open. Select either Field guide link again to restore the same window with your selection and comparison intact. Returning to Desktop Home closes the guide.

Older Desktop builds and browsers that block pop-ups open a floating panel. Choose **Minimize** to get back to your room and reopen the guide with your selection and comparison intact. The × closes the panel and clears your selection.

## Find a design

- Select **Last Toll**, **Dust Column**, **Pelagic**, **Union**, **Armada**, **Cortex** or **Legion** to start with that faction’s commander. **Independent** collects standalone designs. **Skyfair** covers the Tower Defense pack.
- Choose **Units** or **Buildings** and a tier to narrow the roster. Typing in search looks across all factions. Try `Armada anti-air` or `Dust Column worker`. On a small screen, swipe the faction and portrait rows sideways.
- Follow **Builds** from a commander to a factory, or **Built by** from a unit back to its producers. These links follow fixed build menus. Lobby overrides and menus that change with your team can differ.
- In a browser window, copy the address to share an entry with another signed-in player. For example, `/#guide/zzz_votive_commander` opens the High Cantor.

## Inspect and compare

Drag the model to turn it. Scroll or pinch to zoom. The three controls start or stop rotation, reset the camera and enlarge the viewer. With the model focused, use the arrow keys, plus or minus, and Home. Press Escape to close an expanded view.

Choose a clip beside **Play sound** to hear a selection response, weapon or other effect. Some buildings have only a warning or destruction sound. The field notes are original Within Reason stories. Related stock designs can share a story. For the longer faction histories and opening strategies, see [Dust Column](DUST_COLUMN.md), [The Order of the Last Toll](ORDER_OF_THE_LAST_TOLL.md), [The Pelagic Assembly](PELAGIC_ASSEMBLY.md) and [The Union of Independent Appliances](UNION_OF_INDEPENDENT_APPLIANCES.md).

Select **Pelagic** and open **Read The Thirteenth Lamp** below the field notes on any unit or building. The seven chapters trace the Assembly’s history from a mine accident on Nacre to a disputed rescue on Gannet. **Close story** takes you back to the same design.

For the story of [the two Junes](UNION_OF_INDEPENDENT_APPLIANCES.md#the-two-junes), select **Union** and read the Foreman’s account of the first election. Look up **Handyman**, **Spin Cycle** and **Switchboard** for the repair, the siege and the night shift at Lido.

**Compare** starts with the current entry. Pick a suggestion or search any faction to add up to three more. Each bar shows a value relative to the largest in its row. Lower costs can be an advantage. Select a portrait to inspect that design or use the × to remove it. Your comparison stays available as you browse within the guide.

Values come from base definitions. Divide build time by the builder’s build power for an estimate in seconds at full resources. Energy production shows fixed output. Wind and tide depend on the map. Skyfair entries show gold costs or bounties and lives lost. Match settings, scripts and upgrades can change these values.

## Refresh the catalog

The checked-in snapshots use BAR test-32317-cc6cdd6. Normal web builds need no BAR installation. The server reads stock models, pictures, skins and some sounds from its installed BAR Rapid package on demand. A missing package or a version mismatch can leave individual previews unavailable. WebGL 2 is required for 3D. The guide shows the portrait when WebGL 2 is unavailable or the custom design uses a model format other than S3O. Some designs have no recorded sounds. Models use the file’s initial pose without executing game scripts.

To refresh the snapshots after a balance or asset change, install workspace dependencies and set `BAR_DATA` to a local BAR data directory and `BAR_SDP` to the corresponding game package file under its `packages` directory. Use a trusted BAR installation. The custom exporter needs Python 3.10 or newer and a system Lua 5.3 or 5.4 library.

```sh
npx tsc -b shared server
node scripts/atlas-stock.mjs "$BAR_DATA"
python3 scripts/atlas-custom.py "$BAR_SDP"
npm run typecheck
npm run build
npm test
```

For a custom-only change with an up-to-date stock snapshot, run just the Python exporter and check the result with `npm test -- web/tests/atlas-custom.test.ts web/tests/fieldGuide.test.ts`. Commit the affected pack snapshots and add field notes for new designs. A local S3O v0 file must have a valid header and reference available textures. Other custom model formats use the portrait.

The [stock exporter](../scripts/atlas-stock.mjs) walks the three commander build trees. The [custom exporter](../scripts/atlas-custom.py) resolves the local packs and their inherited definitions with a [Lua helper](../scripts/atlas-custom.lua). Each pack has one generated file in [web/src/atlas/custom/](../web/src/atlas/custom/) named after its manifest ID. Private designs stay with the pack that defines them, even if they reuse another pack’s portrait. The exporter skips unchanged snapshots and removes generated files for retired packs. The guide loads all pack snapshots and sorts designs by unit ID. Review changes to other packs before committing.

Update [field notes](../web/src/atlas/lore.ts) for new designs. A new collection also needs a name, lead design, crest and color in [catalog.ts](../web/src/atlas/catalog.ts). Vite publishes the referenced local media. Restart the development server after changing those paths.

# Dust Column playtest

Enable the Dust Column faction in Standard at normal tech. Pick it on your human slot. Enable Legion in the game options for a fourth starting faction. The separate Dust Column group grants individual units to stock factories and is optional.

The Marshal uses the installed Armada commander chassis. Open with a Barracks for infantry or a Motor Pool for vehicles. Both train Field Workers. A Worker builds an Arsenal for heavy units and Engineers. Engineers unlock advanced income, strategic defenses and the SCUD Storm. This is a land roster with shared BAR infrastructure and a stock shipyard for water starts.

## Reproducing the test

With Recoil, stable BARb, an indexed BAR game and Full Metal Plate 1.7 installed on Linux, run the following from the repository root.

```sh
npm run verify:factions
npm run verify:factions -- --picker
```

Both runs start four teams and check the spawned commanders and real factory orders. The second starts the human slot on Cortex and sends the pregame selection message after initialization. The test uses ordinary starting resources through the first Rebel, then supplies metal and energy and has the Marshal assist the Worker. The test measures production time, with no claim about economy balance. The log stays in a fresh .test-sandbox subdirectory.

## How registration works

Each extra faction has a commander unit in the standard custom unit catalog. The shared CUSTOM_FACTIONS registry links its display name, commander ID and private unit group. Enabling the commander bundles that group's assets without granting its build buttons to stock factories. Explicitly shared units keep their normal builder rules. Lobby presets store the commander ID with the other enabled content.

The archive appends new sides after BAR's fixed side indices. Mark each commander's custom parameters with wr_faction and iscommander. BAR initially accepts only its own start units, so the factions gadget restores the lobby selection after initialization and listens for additional commander selections until the game starts. Random still chooses from stock factions.

The native BAR picker currently derives its translated label from the first three letters of the commander ID. All custom IDs start with zzz. Before adding another custom faction, give the in-game picker distinct labels based on the full commander ID. Lobby choices already use full names.

# Dust Column

Enable any subset in **Standard → Manage Custom Units → Ground or Defense**. All three factions use bot labs for infantry and vehicle plants for vehicles. Sharpshooter, Marauder, Rocket Buggy and SCUD Launcher default to T2. Other units default to T1.

The Worker builds a basic Armada base for any faction. Angry Mob has seven animated fighters sharing health and orders. Toxin spray has a secondary shot which leaves a damaging patch for six seconds. The tractor resists its own residue. Its spray and residue and the Storm�s fallout deal double damage to Dust infantry and light ground bots. The two demolition units use engine proximity self-destruction.

## Field structures

The Worker can build the Stinger Site (three rotating missile crews) and SCUD Storm (nine launch positions) when enabled under Defense. The Storm starts on hold fire. Order a ground attack to fire a salvo, then allow 120 seconds for reload. It costs 9,000 metal and 126,000 energy. Budget 100 metal and 12,000 energy per missile. Anti-nukes can intercept individual missiles. The T2 mobile SCUD Launcher is a different unit.

## Artwork and sound

[Front and rear views of all 16 entries](source/roster.jpg)

The rigs use low-poly articulated S3O pieces. The Worker swings a shovel during construction, the group marches out of phase, and vehicles have driven wheels, moving pennants, weapon recoil and rotating mounts. Quad Cannon cycles through four firing points. The Buggy and SCUD hide spent rounds until reload.

The pack includes 129 Ogg Vorbis replies recorded with the custom ElevenLabs voice Dust Column - Veteran 1 and 28 WAV fallbacks from the same takes. The clips retain the original pitch and timing of the performances. Editing is limited to trimming, level matching and brief fades. The new ElevenLabs v4 scripts and casting notes are in [voices.json](source/voices.json). Rebuilding meshes leaves the audio unchanged.

BAR strips UnitDef selection and order sounds. Each folder therefore carries its own LuaUI widget. Only the alphabetically first enabled Dust Column unit keeps its widget running. It reads dustvoice from the enabled definitions, plays audio paths directly and limits replies to one per 1.25 seconds. This includes a fallback for direct orders. Spectators, opponents, automatic orders and selection shrinkage do not trigger replies. Numbered Ogg clips (or local WAVs) for select, ok, attack, build and repair cycle by event.

## Rebuild and verify

Use Python with NumPy, Pillow and lupa. Run from the repository root.

```sh
python -B mutators/units/zzz_dust_worker/source/build.py
python -B mutators/units/zzz_dust_worker/source/verify.py
npm run validate:units
```

The generator rewrites all 16 Dust Column folders. Edit models.py for the meshes, motion.py for Lua unit scripts and reply.lua for widget behaviour. The offline Lua 5.1 tests exercise callbacks with simulated engine functions and check model piece references, group selection, cooldowns, reloads and WAV paths. Use a sound-enabled BAR client for final listening and a live match for balance.

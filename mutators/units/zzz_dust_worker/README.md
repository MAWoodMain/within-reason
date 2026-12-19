# Dust Column

Enable any subset in **Standard → Manage Custom Units → Ground**. All three factions use bot labs for infantry and vehicle plants for vehicles. Sharpshooter, Marauder, Rocket Buggy and SCUD Launcher default to T2. Other units default to T1.

The Worker builds a basic Armada base for any faction. Angry Mob has seven animated fighters sharing health and orders. Toxin spray deals direct splash damage. The two demolition units use engine proximity self-destruction.

## Artwork and sound

[Front and rear views of all 14 units](source/roster.jpg)

The rigs use low-poly articulated S3O pieces. The Worker swings a shovel during construction, the group marches out of phase, and vehicles have driven wheels, moving pennants, weapon recoil and rotating mounts. Quad Cannon cycles through four firing points. The Buggy and SCUD hide spent rounds until reload.

The 28 mono 22.05 kHz WAVs are edited ElevenLabs eleven_v4 performances. See [casting and lines](source/voices.json). Vehicle crews use radio filtering and the mob layers voices. The recordings ship with the units. Rebuilding meshes never calls ElevenLabs.

BAR strips UnitDef selection and order sounds. Each folder therefore carries its own LuaUI widget. Only the alphabetically first enabled Dust Column unit keeps its widget running. It reads dustvoice from the enabled definitions, plays WAV paths directly and limits replies to one per 1.25 seconds. This includes a fallback for direct orders. Spectators, opponents and selection shrinkage do not trigger replies.

## Rebuild and verify

Use Python with NumPy, Pillow and lupa. Run from the repository root.

```sh
python -B mutators/units/zzz_dust_worker/source/build.py
python -B mutators/units/zzz_dust_worker/source/verify.py
npm run validate:units
```

The generator rewrites all 14 Dust Column folders. Edit models.py for the meshes, motion.py for Lua unit scripts and reply.lua for widget behaviour. The offline Lua 5.1 tests exercise callbacks with simulated engine functions and check model piece references, group selection, cooldowns, reloads and WAV paths. Use a sound-enabled BAR client for final listening and a live match for balance.

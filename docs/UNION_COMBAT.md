# 🔌 Union combat checks

All 108 Union designs passed five isolated Recoil 2026.09.03 exercises on BAR test-32317-cc6cdd6. These checks measure whether each design can perform a combat role. Different targets, ranges and armour classes make the damage numbers unsuitable for ranking units.

Run from the repository root with BAR installed.

```sh
for group in ground flight naval defence support; do
    npm run verify:factions -- --union --exercise="$group" || exit 1
done
```

| Exercise | Designs | Pass condition |
| --- | ---: | --- |
| [Ground](../scripts/verify-union-ground.lua) | 28 | Hit the assigned tank or aircraft, including proximity detonation and EMP. |
| [Flight](../scripts/verify-union-flight.lua) | 10 | Hit the assigned target, acquire visual or radar contact, or deliver infantry that damage the target. |
| [Naval](../scripts/verify-union-naval.lua) | 15 | Move armed vessels and hit the specified target classes across 19 trials, including secondary weapons. |
| [Defence](../scripts/verify-union-defence.lua) | 9 | Hit six targets, absorb artillery fire, intercept a missile and hit an unprotected target. |
| [Support](../scripts/verify-union-support.lua) | 46 | Take attributed enemy fire. All 11 repair units must also restore allied health. |

Ground and defence use Full Metal Plate 1.7. The other runs use Supreme Isthmus v2.1. Ground and naval firing tests use controlled targets. The [specialist matchups](UNION_SPECIAL.md) cover opponents that fight back. The ground exercise also caught a shutdown error when Cold Reception was still slowing a target. The corrected build exited cleanly.

## Observed results

Ground and defence values show the first qualifying hit. Naval values show the first hit per tested weapon type and target. Support values show damage taken during the test window and any net repair. Small differences between runs are expected.

| Design | Exercise | Result |
| --- | --- | --- |
| Air Filter | Ground | 110.3 damage dealt |
| Air Fryer | Flight | 14 damage dealt (rounded up) |
| Air Purifier | Ground | 150.4 damage dealt |
| Baby Monitor | Support | 235.6 damage taken |
| Boiler Room | Support | 97.2 damage taken |
| Bottle Rocket | Ground | 2003.1 damage dealt |
| Bread Dropper | Flight | 111 damage dealt (rounded up) |
| Bug Zapper | Defence | 250.6 damage dealt |
| Bulk Bin | Support | 97.2 damage taken |
| Canning Machine | Ground | 270.7 damage dealt |
| Carpet Cleaner | Flight | 258 damage dealt (rounded up) |
| Ceiling Fan | Support | 97.2 damage taken |
| Ceiling Hoist | Support | 110.3 damage taken, restored 142.8 allied HP |
| Change Machine | Support | 235.6 damage taken |
| Circuit Breaker | Ground | 106.4 EMP dealt |
| Coffee Grinder | Flight | 10 damage dealt (rounded up) |
| Coin Return | Support | 97.2 damage taken |
| Cold Chain | Support | 97.2 damage taken |
| Cold Reception | Ground | 300.7 damage dealt |
| Complaint Department | Defence | 1626.6 damage dealt |
| Convection Works | Support | 97.2 damage taken |
| Deckhand | Support | 235.6 damage taken, restored 634.8 allied HP |
| Deep Clean | Naval | 225.5 vs battleship, 15.1 vs battleship, 225.5 vs submarine |
| Defibrillator | Support | 97.2 damage taken, restored 571.2 allied HP |
| Desalinator | Support | 342.8 damage taken |
| Desk Fan | Flight | 126 damage dealt (rounded up) |
| Diver | Support | 342.8 damage taken, restored 1777.4 allied HP |
| Doorbell | Support | 97.2 damage taken |
| Doorstop | Support | 270.6 damage taken |
| Drain Cleaner | Ground | 225.6 damage dealt |
| Drain Snake | Naval | 280.7 vs submarine |
| Dust Collector | Ground | 200.5 damage dealt |
| Electrician | Support | 97.2 damage taken, restored 599.8 allied HP |
| Extractor Hood | Naval | 200.5 vs gunship, 63.1 vs gunship |
| Final Notice | Defence | Dealt 12,501 damage to the unprotected target |
| Fire Hose | Naval | 350.6 vs battleship, 138.3 vs gunship |
| Fish Finder | Support | 342.6 damage taken |
| Floodlight | Defence | 71.1 damage dealt |
| Fly Swatter | Defence | 115.3 damage dealt |
| Food Processor | Ground | 1303.1 damage dealt |
| Garbage Disposal | Naval | 781.8 vs submarine |
| Hair Dryer | Ground | 9.0 damage dealt |
| Handyman | Support | 97.2 damage taken, restored 228.5 allied HP |
| Harpoon | Flight | 376 damage dealt (rounded up) |
| Heat Pump | Support | 97.2 damage taken |
| Immersion Heater | Support | 342.6 damage taken |
| Kettle | Support | 97.2 damage taken |
| Laser Pointer | Ground | 2506.2 damage dealt |
| Laundry Basket | Flight | Delivered a Hair Dryer that hit its target |
| Leaf Blower | Ground | 160.4 damage dealt |
| Lighthouse | Naval | 47.6 vs battleship |
| Live Wire | Ground | 22.1 damage dealt |
| Marine Battery | Support | 342.6 damage taken |
| Mechanic | Support | 97.2 damage taken, restored 828.2 allied HP |
| Milk Frother | Ground | 12.0 damage dealt |
| Mint | Support | 97.2 damage taken |
| Mist Collector | Naval | 6.0 vs battleship, 80.2 vs gunship |
| Nail Gun | Ground | 14.5 damage dealt |
| Night Light | Defence | 18.6 damage dealt |
| Pepper Mill | Naval | 250.6 vs gunship |
| Plunger | Naval | 342.8 vs battleship |
| Pontoon Workshop | Support | 235.5 damage taken, restored 1015.7 allied HP |
| Pool Cleaner | Naval | 350.8 vs submarine |
| Potato Cannon | Ground | 182.3 damage dealt |
| Power Bank | Support | 97.2 damage taken |
| Power Tools | Support | 97.2 damage taken |
| Power Washer | Naval | 70.2 vs battleship |
| Pressure Cooker | Defence | 300.6 damage dealt |
| Pressure Works | Support | 235.6 damage taken |
| Roller Skate | Ground | 5.4 damage dealt |
| Roomba of Doom | Ground | 787.9 damage dealt |
| Salt Shaker | Naval | 115.3 vs gunship |
| Scanner | Support | 97.2 damage taken |
| Scrap Crusher | Support | 97.2 damage taken |
| Scrap Magnet | Support | 97.2 damage taken |
| Service Drone | Support | 110.3 damage taken, restored 342.7 allied HP |
| Sink Works | Support | 235.6 damage taken |
| Small Appliances | Support | 97.2 damage taken |
| Smoke Alarm | Defence | Intercepted the strike and protected the target at full health |
| Smoke Detector | Flight | Gained radar contact |
| Soda Siphon | Ground | 104.2 damage dealt |
| Spin Cycle | Ground | 14.0 damage dealt |
| Splash Guard | Defence | Shield charge dropped from 2,610 to 2,332 on impact |
| Sprinkler | Naval | 9.0 vs battleship |
| Staple Gun | Ground | 157.4 damage dealt |
| Steam Iron | Ground | 731.8 damage dealt |
| Sump Pump | Support | 342.6 damage taken |
| Sun Lounger | Support | 97.2 damage taken |
| Switchboard | Support | 97.2 damage taken |
| Tanning Bed | Support | 97.2 damage taken |
| Tennis Server | Ground | 250.6 damage dealt |
| Test Kitchen | Support | 97.2 damage taken |
| The Dishwasher | Naval | 118.3 vs battleship, 225.5 vs submarine |
| The Foreman | Ground | 19.2 damage dealt |
| The Industrial Blender | Ground | 451.0 damage dealt |
| The Toaster | Ground | 8.0 damage dealt |
| Tool Rack | Support | 97.2 damage taken, restored 571.2 allied HP |
| Tow Truck | Support | 97.2 damage taken, restored 257.1 allied HP |
| Turbo Fan | Flight | 752 damage dealt (rounded up) |
| Twin Tub | Ground | 330.8 damage dealt |
| Ventilation Works | Support | 97.2 damage taken |
| Water Hammer | Naval | 300.7 vs battleship |
| Water Wheel | Support | 235.6 damage taken |
| Watertight Bin | Support | 342.6 damage taken |
| Webcam | Flight | Gained visual contact |
| Wet Vac | Ground | 116.3 damage dealt |
| White Goods | Support | 97.2 damage taken |
| White Noise | Support | 97.2 damage taken |

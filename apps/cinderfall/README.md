# Cinderfall — world test

A third-person, dark-fantasy world to walk around in, built to measure how
well the game runs on phones and computers before deciding on levels and story.

```sh
pnpm install
pnpm --filter @pb/cinderfall dev       # http://localhost:5173 (also on your network, for a phone)
pnpm --filter @pb/cinderfall build     # static files in apps/cinderfall/dist
```

**Controls.** Computer: WASD to move, Shift to run, click and move the mouse
to look. Phone: left thumb is a joystick (push to the edge to run), right
thumb drags to look.

**Quality.** Auto picks Low / Medium / High from the device. Once everything has
loaded, it gives up a little sharpness, then the scenery's shadows, then bloom
while the frame rate stays under 40 (the first small step, under 50), but never goes below one pixel per CSS pixel
unless it is under 25. If that does not help (a phone saving power at 30 a
second), the picture goes back.
Menu > Settings forces a level (remembered on the device);
`?q=low|medium|high` in the URL forces one for a single visit. "Show frame
rate" there brings up a panel with frames per second, frame time, resolution,
draw calls and triangles.

**Loading.** `tools/pack.py` makes everything in `public/` small; run it after
any other tool in `tools/`. `src/net.ts` fetches (what is needed to begin
first, all at once), `src/unpack.ts` puts the models back together.

**Saving.** By itself, to the browser's own storage (`src/save.ts`): embers,
dropped embers, fires lit, the last fire rested at, points gained
(`src/growth.ts`) and whether Nightshade is dead. Going on starts at that fire.

## Where things come from

| Part | Source |
|---|---|
| Hero | `public/models/hero.gltf.json`: made on Higgsfield (Meshy 7, image to 3D, rigged) from `art-source/hero-a-pose.jpg`. Textures shrunk from 2048 PNG to 1024 WebP (13.6 MB → 2.2 MB, `art-source/hero.glb`), then written as one JSON glTF so the artifact host can serve it. The original is `art-source/hero-original.glb`. |
| Enemies | Four characters from [Mixamo](https://www.mixamo.com), free to use in games: Paladin J Nordstrom (with the clips they all share), Skeletonzombie, Castle Guard, Nightshade. Converted, and the last three recoloured to suit the ash, by `tools/convert-enemy.mjs`: `public/models/{enemy,soldier,guard,boss}.gltf.json`. The clips are fitted to each body as it loads (`src/enemy.ts`). |
| Hero animation | Computed in `src/hero.ts` from the skeleton: the model's rig came with no motion. |
| Enemies' arms | Built in code (`src/arms.ts`): the soldiers' chipped sword, the guards' mace and tall shield, the boss's greatsword, crown and cape. |
| Sword | Built in code (`src/sword.ts`) after `art-source/sword.jpg`. |
| Title art | `src/assets/title.jpg`, made in Gemini. |
| Surfaces and sky | Photo scans from [Poly Haven](https://polyhaven.com) (CC0): burned_ground_01, rocky_trail, rock_face_03, medieval_blocks_03, bark_willow, rusty_metal_04 and the sky belfast_sunset_puresky. Prepared by `tools/bake-photos.py` into `public/photo` (half size in `s/`, for phones). |
| Rocks, dead wood, wreckage | Photo-scanned models from Poly Haven (CC0): namaqualand_cliff_01, rock_face_01, boulder_01, namaqualand_boulder_02, namaqualand_boulder_03, namaqualand_boulder_05, dead_tree_trunk_02, dry_branches_medium_01, wooden_barrels_01, gothic_statue, kite_shield, large_castle_door. Made light by `tools/bake-scans.py` (66,000 triangles down to 900 for a boulder, the detail kept in one shared picture): `public/models/scans.json`, `public/photo/scans_*`. |
| World | The rest (terrain, ruins laid stone by stone in `src/ruins.ts`, graves, trees, chains) is generated in code from fixed seeds. |
| Font | Cinzel (SIL Open Font License), `src/assets/cinzel-latin.woff2`. |

## Music

Our own, written as a score in `tools/bake-music.py` and played by the
MuseScore General SoundFont (MIT licence, parts CC0). Only the fight with
Nightshade has any (`src/music.ts`).

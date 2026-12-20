# Hollowreach — world test

A third-person, dark-fantasy world to walk around in, built to measure how
well the game runs on phones and computers before deciding on levels and story.

```sh
pnpm install
pnpm --filter @pb/hollowreach dev       # http://localhost:5173 (also on your network, for a phone)
pnpm --filter @pb/hollowreach build     # static files in apps/hollowreach/dist
```

**Controls.** Computer: WASD to move, Shift to run, click and move the mouse
to look. Phone: left thumb is a joystick (push to the edge to run), right
thumb drags to look.

**Quality.** Auto picks Low / Medium / High from the device and lowers the
resolution, then bloom, then shadows while the frame rate stays under 30.
The buttons at the top right force a level (remembered on the device);
`?q=low|medium|high` in the URL forces one for a single visit. The panel at
the top left shows frames per second, frame time, resolution, draw calls and
triangles.

## Where things come from

| Part | Source |
|---|---|
| Hero | `public/models/hero.gltf.json`: made on Higgsfield (Meshy 7, image to 3D, rigged) from `art-source/hero-a-pose.jpg`. Textures shrunk from 2048 PNG to 1024 WebP (13.6 MB → 2.2 MB, `art-source/hero.glb`), then written as one JSON glTF so the artifact host can serve it. The original is `art-source/hero-original.glb`. |
| Hero animation | Computed in `src/hero.ts` from the skeleton: the model's rig came with no motion. |
| Sword | Built in code (`src/sword.ts`) after `art-source/sword.jpg`. |
| Title art | `src/assets/title.jpg`, made in Gemini. |
| World | Everything else (terrain, sky, ruins, trees, chains, textures) is generated in code from fixed seeds: no downloads. |
| Font | Cinzel (SIL Open Font License), `src/assets/cinzel-latin.woff2`. |

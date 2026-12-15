# Noam Productions intro

A 6-second animated logo intro for every Noam Productions app. No dependencies.

1. **0–0.5s** Empty, dark sky. Distant lightning, a low rumble.
2. **0.5–2.8s** About 20 pieces of the logo (the gear ring, the N's pillars and
   tube, every gear, each letter of NOAM, PRODUCTIONS) slam into place, faster
   and faster: screen shake, sparks, electric arcs, lightning strikes.
3. **2.95–3.95s** Overload: the gears jam and jerk, grinding sparks pour out,
   arcs jump between the gears, the filament glows red-hot, everything shakes.
4. **3.95s** Breakthrough: one big flash, the gears break free and spin fast,
   the sky lights up, light rays, the logo blazes.
5. **4.4–6s** A shine sweeps across the logo, embers rise, fade into the app.

Full-screen flashes are kept at least 0.34s apart (under 3 a second).
Viewers with "reduce motion" on see the finished logo and a slow fade.

## Use it in an app

Copy these into the app's public folder (for example `public/intro/`):
`noam-intro.js`, `noam-plate.jpg`, `noam-pieces.webp`, `noam-pieces.json`,
and the `sfx/` folder if there is one.

```html
<script src="/intro/noam-intro.js"></script>
<script>
  NoamIntro.play({ base: '/intro/', once: true, onDone: () => startApp() });
</script>
```

Options: `base` (folder of the files above), `sound` (browsers only allow audio
after a tap, so pass `true` from a click handler), `skippable` (default true:
tap or any key skips to the finished logo), `once` (play once per browser
session), `onDone`, `at` (freeze at a time, for testing).
`play()` returns `{ skip(), done }`, where `done` is a Promise.
If the images fail to load within 4 seconds the intro steps aside and calls `onDone`.

## Sound

The intro plays `sfx/impact.mp3`, `sfx/thunder.mp3`, `sfx/overload.mp3`,
`sfx/blast.mp3` and `sfx/rumble.mp3` (AI-generated sound effects), timed to the
picture: an impact on every piece, a thunder crack on each lightning strike,
the grinding overload, the blast and a thunder boom at the breakthrough.
`thunder.mp3` holds a crack (0–0.4s) and a rolling boom (1.0–2.35s); the `USE`
table in `noam-intro.js` sets each file's level and which part is played.
Any file that is missing is synthesized in the browser instead.

## Rebuilding the pieces

The pieces are cut from `noam-logo.jpg` by `build/make_pieces.py`
(needs `opencv-python-headless` and `numpy`):

```bash
python3 build/make_pieces.py
```

It writes `noam-plate.jpg` (the sky with the logo removed), `noam-pieces.webp`
and `noam-pieces.json`, plus `build/debug-*.jpg` to check the cut.
Open `index.html` through a local server to try it; `index.html?t=3.5` freezes a frame.

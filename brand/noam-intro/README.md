# Noam Productions intro

A ~5.5 second animated logo intro for every Noam Productions app. No dependencies.

Sequence: the logo fades in dim from the first frame → blue energy runs in along
its circuit lines → its gears start turning to clockwork ticks and speed up →
the filament flickers and ignites in a flash, spark burst and light rays →
a metallic shine sweeps across → fade into the app.

## Use it in an app

Copy `noam-intro.js` and `noam-logo.jpg` into the app's public folder, then:

```html
<script src="noam-intro.js"></script>
<script>
  NoamIntro.play({ logo: 'noam-logo.jpg', once: true, onDone: () => startApp() });
</script>
```

Options: `logo`, `sound` (browsers only allow audio after a tap, so pass `true`
from a click handler), `skippable` (default true: tap or any key skips),
`once` (play once per browser session), `onDone`, `at` (freeze at a time, for testing).

`play()` returns `{ skip(), done }`, where `done` is a Promise.
Viewers with "reduce motion" turned on get a short fade of the logo instead.

Open `index.html` through a local server to try it; `index.html?t=2.7` freezes a frame.

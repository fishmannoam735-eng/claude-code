# Stage 4 — 3D dressing + clockwork dragon: Gemini prompts

Goal (Noam, 2026-12-07): every object on the table highly detailed and as realistic
as possible, inside the dark, mysterious look of Stage 3.

How the pictures are used:
- **Set A, material photos:** become real surface textures in the game. The code makes
  bump (normal) and gloss maps from them, so brass shows scratches and wear, wood shows
  grain, and iron shows pitting under the lights.
- **Set B, the room panorama:** a 360° picture of the dark workshop. Shiny metal, the
  chrome ball and the glass reflect it, in place of the plain studio light used now.
- **Set C, hero objects:** each picture becomes a textured 3D model (image-to-3D on
  Higgsfield, a paid step: price quoted before anything runs). Glass parts stay in code
  (real see-through glass), so the pictures show the metal parts only.

Delivery: use Gemini's download button (full size), then upload the pictures here.
Run each prompt in its own new chat, so styles don't bleed together.

---

## Set A — material photos (square 1:1, seamless)

Same ending for all five; only the first sentence changes.

### A1 — Aged brass
```
A seamless tileable texture photo of aged brass sheet metal: warm golden brass with darker tarnish in patches, fine circular polishing marks, tiny scratches and small dents, a few faint fingerprint smudges. Shot perfectly flat and straight from above, even soft lighting, no shadows, no reflections of objects, no perspective. The pattern must tile seamlessly on all four edges. No text, logos or watermark. Square 1:1, maximum resolution, ultra-detailed macro photo.
```

### A2 — Copper with patina
```
A seamless tileable texture photo of old hammered copper: rich reddish copper with small hammer dents, darker oxidised areas and a few spots of blue-green verdigris patina in the low spots. Shot perfectly flat and straight from above, even soft lighting, no shadows, no reflections of objects, no perspective. The pattern must tile seamlessly on all four edges. No text, logos or watermark. Square 1:1, maximum resolution, ultra-detailed macro photo.
```

### A3 — Dark walnut cabinet wood
```
A seamless tileable texture photo of dark polished walnut wood: deep brown with black streaks, long straight grain running top to bottom, fine pores, a satin varnish finish with light wear. Shot perfectly flat and straight from above, even soft lighting, no shadows, no reflections of objects, no perspective. The pattern must tile seamlessly on all four edges. No text, logos or watermark. Square 1:1, maximum resolution, ultra-detailed macro photo.
```

### A4 — Blackened iron
```
A seamless tileable texture photo of blackened forged iron: near-black metal with a subtle blue-grey sheen, fine hammer texture, small pits and light rust freckles, worn smoother and slightly brighter on raised areas. Shot perfectly flat and straight from above, even soft lighting, no shadows, no reflections of objects, no perspective. The pattern must tile seamlessly on all four edges. No text, logos or watermark. Square 1:1, maximum resolution, ultra-detailed macro photo.
```

### A5 — Worn dark leather
```
A seamless tileable texture photo of old dark oxblood leather, like an ancient book cover: fine pebbled grain, creases, scuffed and lighter worn patches, tiny cracks. Shot perfectly flat and straight from above, even soft lighting, no shadows, no reflections of objects, no perspective. The pattern must tile seamlessly on all four edges. No text, logos or watermark. Square 1:1, maximum resolution, ultra-detailed macro photo.
```

---

## Set B — the workshop panorama (2:1)

### B1 — 360° room for reflections
```
A full 360-degree equirectangular panorama (2:1, the format used for VR and 3D environment maps) taken from the middle of a dark wizard-inventor's workshop at night. Mostly deep shadow. Light comes from: a tall arched window with a stormy violet sky on one side, a cluster of warm candles on a workbench, a few glowing cyan potion bottles on shelves, and a faint blue glow from a crackling arcane machine. Dark oak beams, brass pipes, cluttered shelves, hanging chains. The left and right edges must join seamlessly. No people, no creatures, no text, logos or watermark. 2:1, maximum resolution.
```

---

## Set C — hero objects for image-to-3D

Each one shows a single object, whole and uncropped. The background is plain mid-grey,
with even soft studio light, no strong shadows and nothing else in the picture.
Image-to-3D reads the shape from one view, so the views are chosen to show it best.

### C1 — The clockwork dragon (hero; it perches on the back panel)
```
A highly detailed clockwork mechanical dragon, seen exactly from the side (profile view, facing left), perched on a short horizontal brass beam. Built from aged brass and copper plates over visible gears, pistons and springs, riveted seams, blackened-iron claws, faint glowing cyan runes etched along its neck and a soft cyan glow in its eyes and chest furnace. Wings folded along its back, mouth closed, tail curled down behind the beam. The whole dragon fits in the frame with space around it. Plain flat mid-grey background, even soft studio lighting, no cast shadow on the background. Photorealistic, ultra-detailed, like a museum piece. No text, logos or watermark. 1:1, maximum resolution.
```

### C2 — The floating grimoire
```
A single ancient spellbook lying open, seen from a three-quarter view from above and in front. Thick dark leather cover with brass corner guards, a brass clasp and a small gear set into the cover, yellowed thick parchment pages filled with faint handwritten scribbles and diagrams that are not real letters, a ribbon bookmark. Plain flat mid-grey background, even soft studio lighting, no cast shadow on the background, nothing else in the picture. Photorealistic, ultra-detailed. No text, logos or watermark. 1:1, maximum resolution.
```

### C3 — The Arcane Reactor cradle (the glass orb is added in code)
```
A round brass and copper machine base, seen from a three-quarter view from above and in front: a heavy circular pedestal with riveted plates and a ring of small gears, three curved brass claws rising from it that would hold a large glass sphere (the sphere itself is NOT there, the claws hold empty space), thick copper cables, small pressure gauges and glowing cyan rune lamps around the base. Plain flat mid-grey background, even soft studio lighting, no cast shadow on the background, nothing else in the picture. Photorealistic, ultra-detailed. No text, logos or watermark. 1:1, maximum resolution.
```

### C4 — Arcane coil bumper
```
A single arcane Tesla coil as a pinball bumper, seen from a three-quarter view from above and in front: a round blackened-iron base, a tall stack of tightly wound copper wire around a brass core, a brass crown ring with small spikes at the top, little ceramic insulators and rivets. Plain flat mid-grey background, even soft studio lighting, no cast shadow on the background, nothing else in the picture. Photorealistic, ultra-detailed. No text, logos or watermark. 1:1, maximum resolution.
```

### C5 — Steam boiler
```
A small upright steam boiler, seen from a three-quarter view from the front: a riveted copper tank with brass bands, a pressure gauge with a glass face, a brass safety valve and whistle on top, a small blackened-iron firebox door at the bottom with a faint orange glow, a few copper pipes. Plain flat mid-grey background, even soft studio lighting, no cast shadow on the background, nothing else in the picture. Photorealistic, ultra-detailed. No text, logos or watermark. 1:1, maximum resolution.
```

### C6 — The orrery
```
A brass orrery (mechanical model of the planets), seen from a three-quarter view from above and in front: a round brass base with engraved rings, a central glowing amber sun, thin curved brass arms holding small planets of polished stone and metal, small gears visible in the base. Plain flat mid-grey background, even soft studio lighting, no cast shadow on the background, nothing else in the picture. Photorealistic, ultra-detailed. No text, logos or watermark. 1:1, maximum resolution.
```

---

## Set D — the side bumpers (slingshots)

Their triangle shape must match the physics exactly, so they are built in code with
real detail: rubber rings stretched round brass posts, a steel kicker arm that snaps
on a hit, screws and a bevelled cover plate. Gemini paints only the cover plate art;
the code cuts it to the exact triangle and makes the runes glow.

### D1 — Slingshot cover plate art
```
Flat artwork for a decorative pinball slingshot cover plate, seen perfectly flat and straight from above like a scan. A dark smoked-glass panel with a thin engraved brass border. Inside: an arcane design of a clockwork gear interlocked with a rune circle, with lightning-like cyan energy lines running from the gear's centre toward the corners, and fine etched filigree. Mostly very dark, with the rune and energy lines glowing cyan. Fill the whole square with the design and keep the important parts near the centre and along the left and bottom edges (the panel will be cut into a triangle). No text, letters, numbers, logos or watermark. Square 1:1, maximum resolution, ultra-detailed.
```

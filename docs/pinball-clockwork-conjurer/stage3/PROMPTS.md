# Stage 3 — Art: Gemini prompts

## Round 2 (current): an art kit, assembled in code

Round 1 (Prompts 1 and 2 below) gave the right style, but Gemini redrew the layout
instead of following the map. overlay-check-v1.jpg shows it: the magic circle lands on
the flippers, there are about 12 painted holes where the table has 2, and the slings,
rails and reactor rings are all in the wrong places. Gemini is strong at art and
weak at exact placement, so round 2 asks for art only:
- A: a plain background sheet with no structure.
- B: the emblems as separate pieces on black.
- C: the annex desk surface.

The code then places every emblem at its exact layout position, draws the rail
outlines, holes and rune paths, and adds the lettering. Prompt 3 (back panel) and the
optional Prompt 4 stay as they are.

Tip: use Gemini's download button (full size) or a share link, not a screenshot.
The round 1 playfield arrived at only 756×1344.

### Prompt A — Playfield background sheet (attach concept-v2-annex.webp for style)

```
Using image 1 for style and colour mood only, create one continuous sheet of aged blueprint parchment, seen perfectly flat and straight from above like a high-resolution flatbed scan. Warm cream and honey tones with soft darker edges.

Spread evenly across the whole sheet, edge to edge: fine dark-blue ink technical drawings of gears, cogs, clock movements, orreries and astrolabe parts, a faint drafting grid, construction lines and measurements marks, ink splatters, old coffee stains, tiny scribbles that are not real letters. Keep the density even everywhere with no focal point, because game pieces will be placed all over it.

No border, no frame, no table outline, no rails, no lanes, no holes, no glowing circles, no emblems, no big central drawing. No text, letters, numbers, logos or watermark. 9:16 portrait, maximum resolution, crisp fine linework.
```

### Prompt B — Emblem sheet (attach concept-v2-annex.webp for style)

```
Using image 1 for style only, create a sheet of four separate emblems on a pure black background, arranged in a 2 by 2 grid. Each emblem is centred in its quarter with clear black space all around it, nothing touches the edges or the other emblems. Perfectly flat top-down view, every circle perfectly round (not an ellipse), no perspective, no shadows.

Top left: a large glowing turquoise arcane magic circle drawn in luminous ink, outer ring of rune glyphs, inner clockwork gear pattern, small gears and star lines inside.
Top right: cold electric-blue glowing containment circles: three thin concentric rings with rune glyphs between them, the centre completely empty and black.
Bottom left: a glowing violet rune ring: one band of rune glyphs between two thin rings, the centre completely empty and black.
Bottom right: an ornate engraved antique brass cartouche frame, wide rectangle, scrollwork corners, completely empty and black inside.

The glow comes only from the ink lines themselves. No text, letters, numbers, logos or watermark. Square 1:1, maximum resolution.
```

### Prompt C — Annex desk surface (attach concept-v2-annex.webp for style)

```
Using image 1 for style only, create the top surface of a wizard's writing desk, seen perfectly flat and straight from above like a scan. Dark polished walnut wood, with an open ancient spellbook lying flat in the lower half of the picture, a parchment star chart and loose notes partly under it, ink blots, quill scratches, a faint quill-drawn enchantment circle. Warm candlelit tones with a few small glowing turquoise ink accents. Handwriting is only scribbles, not real letters.

One continuous surface edge to edge: no border, no frame, no rails, no flippers, no holes, no table shape. No text, letters, numbers, logos or watermark. Square 1:1, maximum resolution, ultra-detailed.
```

---

## Round 1 (superseded for the playfield and annex)

Run these in Gemini image generation, using the best image model on offer at the
highest resolution. For each prompt, attach the pictures named in it, in the order
given. Then send the results back as Gemini share links, or upload them in the chat.

- `guide-playfield.png` (1080×1920, 9:16) and `guide-annex.png` (1024×1024) are drawn
  from the real game layout by `pinball/clockwork-conjurer/sim/guides.mjs`. Every rail, hole
  and toy sits exactly where the physics has it.
- `concept-v2-annex.webp` is the approved concept, used for style only.

Colour key used by both guides:

| Colour | Meaning |
|---|---|
| black | outside the table |
| cream | open surface to paint |
| thick dark brown | a brass rail stands here (paint a thin dark ink outline) |
| grey | a 3D toy stands here (paint only a plain base plate) |
| near-black dot | a hole |
| cyan lines / circle | glowing arcane-ink rune paths / magic circle |
| blue rings | reactor containment circles |
| violet ring | rune ring under the coil bumpers |
| gold frame | empty title cartouche (lettering is added in code) |
| blue-grey block (annex) | glass floor, stays plain |

---

## Prompt 1 — Main playfield (attach guide-playfield.png, then concept-v2-annex.webp)

```
Image 1 is a colour-coded layout map. Use it as the exact composition: every line, hole, circle and shape must stay at exactly the same position, size and angle. Image 2 is for style and colour mood only.

Create the playfield artwork of a premium pinball table called "The Clockwork Conjurer", the workshop of a wizard-inventor where magic and machinery meet. Perfectly flat orthographic top-down view, like a high-resolution flatbed scan of a printed and varnished playfield. No perspective, no tilt, no lamp hot-spots, no cast shadows, nothing standing on the surface.

Style: aged blueprint parchment, warm cream and honey tones, fine dark-blue technical ink drawings of gears, cogs, orreries, astrolabes and alchemy diagrams, a faint drafting grid, ink splatters and old stains, tiny handwritten-looking scribble marks that are not real letters. Rich, sharp, ultra-detailed linework, museum-quality illustration.

Follow the map exactly:
- Black areas: outside the table, fill with plain black.
- Cream areas: the open playfield, paint the parchment artwork here.
- Thick dark-brown lines: brass rails will stand on these. Paint only a narrow dark ink outline exactly along each one.
- Grey shapes: a 3D toy will cover each one. Paint only a plain brass plate or dark stone disc of the same shape, no detail.
- Near-black dots: holes. Paint round dark holes with a thin brass rim.
- Cyan lines: glowing turquoise arcane-ink paths exactly along them, like living magic ink, with small rune glyphs along each path.
- Cyan circle near the bottom: a large glowing turquoise magic circle with runes and a clockwork gear pattern inside.
- Blue rings: concentric containment circles in cold glowing blue ink around the reactor.
- Violet ring: a glowing violet rune ring around the three grey discs at the top right.
- Gold rounded frame: an ornate engraved brass cartouche frame, completely empty inside.
- The narrow strip along the left edge and the strip along the right edge are ball lanes: plain parchment with a few small upward-pointing ink chevrons.

Absolutely no text, letters, numbers, logos or watermark anywhere. No flippers, no ball, no bumpers, no people, no creatures. The flat key colours of image 1 must not appear in the result, they are only a map. 9:16 portrait, maximum resolution, crisp fine detail.
```

## Prompt 2 — The Enchanter's Annex deck (attach guide-annex.png, then concept-v2-annex.webp)

```
Image 1 is a colour-coded layout map. Use it as the exact composition: every line, hole, circle and shape must stay at exactly the same position, size and angle. Image 2 is for style only.

Create the top surface of "The Enchanter's Annex", a small raised wizard's writing desk that is the mini playfield of a fantasy pinball table. Perfectly flat orthographic top-down view, like a scan. No perspective, no cast shadows, nothing standing on the surface.

Style: dark polished walnut wood with inlaid brass fillets at the edges, an open ancient spellbook lying flat in the middle with handwritten-looking rune scribbles (not real letters), a parchment star chart, ink blots, a quill-scratched enchantment circle. Warm candlelit colours with glowing turquoise ink accents. Ultra-detailed, sharp.

Follow the map exactly:
- Black areas: outside, fill with plain black.
- Cream area: the desk surface to paint.
- Thick dark-brown lines: brass rails stand here. Paint only a narrow dark outline along them.
- Grey shapes: 3D toys cover them. Paint only plain brass plates of the same shapes.
- Near-black dot: an inkwell hole with a brass rim.
- Cyan circle and lines: a glowing turquoise enchantment circle and glowing rune-ink paths exactly along them.
- Blue-grey rectangle on the right: plain dark smoky glass, no detail.

No text, letters, numbers, logos or watermark. No flippers, no ball, no people, no creatures. The flat key colours of image 1 must not appear. Square 1:1, maximum resolution.
```

## Prompt 3 — Back panel behind the backbox shelf (attach concept-v2-annex.webp)

```
Using image 1 for style and colour mood only, paint the back wall of a wizard-inventor's magic workshop, as the background panel of a premium pinball machine. Straight-on flat front view, no perspective.

In the centre, a tall arched leaded-glass window with a stormy violet night sky, distant lightning and swirling arcane clouds. Around it, aged plaster and dark oak panelling covered with pinned blueprints, star charts, brass pipes, copper tubing and small gauges. The left third has a plain dark round wooden plaque (a real clock will be mounted on it, so keep it empty). The right third has dark empty wall space (real brass gears will be mounted there). Warm candle glow from below, cold blue light from the window.

No text, letters, numbers, logos or watermark. No people, no creatures, no dragon. Landscape 3:2, maximum resolution, ultra-detailed.
```

## Optional — Prompt 4, animated window (video from the Prompt 3 picture)

```
Animate this picture as a seamless 8-second loop for a pinball machine's back panel. The camera is completely still. Only the window moves: slow drifting storm clouds, two soft lightning flashes that light the room, gentle candle flicker. No new objects, no people, no text. The first and last frames must match.
```

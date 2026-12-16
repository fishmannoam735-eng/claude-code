# THE CLOCKWORK CONJURER — fantasy inventor's magic-lab pinball table

Status: concept locked 2026-12-06 (concept-v2-annex.webp is the reference).
Camera: standing human POV — eye height ~170 cm just behind the lockdown bar,
pitch ~38° down the 6.5°-tilted playfield, ~55° vertical FOV, fixed during live play.
All global pinball rules apply (banner cards not camera moves, nudge/tilt, outlane fix,
Volcano feel numbers, smoothness rules, bot-sim before showing).
Art: Gemini-generated; Noam runs the prompts and delivers pictures via share links
(share.gemini.google / gemini.google.com / lh3.googleusercontent.com are allowed on the
Noam_code environment).

## Theme

A wizard-inventor's workshop fusing magic and machinery: aged blueprint-parchment
playfield with glowing arcane ink, brass gears, bubbling potion vat (real liquid),
Tesla-like arcane coils, a floating grimoire, a glass-orb Arcane Reactor, and a brass
clockwork dragon familiar perched on the back panel.

## Layout (table mm, width 520, length ~900, flippers y≈68)

Six shots fanned left → right from the flippers:

1. Aether Loop (left orbit) — through a brass astrolabe spinner, around behind the
   reactor, exits to the L-A-B top lanes or clean through to the right orbit (combo).
2. Grimoire Vault scoop (back-left) — guarded by 3 gear drop targets; the floating
   spellbook slams shut on the ball to start a spell mission (Fire / Frost / Storm).
3. Enchanter's Annex lift (upper-left) — entry lane + visible brass chain-lift up and
   over the left cabinet wall onto the oversized annex deck. Entry via the mechanical-
   gauntlet side-flipper toss (sim-tuned, exit-angle histogram aimed at the lane) or a
   lit diverter off the Aether Loop. Zone trigger, not a line crossing.
4. Containment Lock (center) — saucer in front of the Arcane Reactor orb; holds 3.3 s,
   kick 650. Three locks → OVERLOAD multiball (reactor overcharges, lights blow out,
   one second of darkness, multiball erupts in blue arc-light).
5. Alembic Ramp (right-center) — copper ramp into a transparent glass-tube rail
   (Catmull-Rom, max h ~46) across the back wall, dropping into the LEFT inlane.
6. Chimney Flue (right orbit) — feeds the arcane-coil bumper nest from the top; soft
   plunge off the crossbow launcher parks on a "Flue" rollover skill shot.

Plus: L-A-B rollovers at the top (lane change on flippers); 3 crystal standup targets
re-sited in an arc just below-right of the annex (~y 430–480, facing the flippers —
the concept edit painted over their original spot); bubbling potion vat with real
liquid beside the left sling; "Springwork Boot" kickback on the left outlane; plunger
lane on the right wall. The orrery goes on a raised brass pedestal beside the reactor
(or gets a solid collider) — never where the ball rolls unprotected. The mechanical
gauntlet is wall-mounted as a real side flipper (in the concept art it lies on the
field as a prop).

## Mini playfield — The Enchanter's Annex (oversized, overhangs the cabinet)

- ~260 wide × 280 deep, raised h≈26, spanning y≈420–700; starts inside the table at
  x≈60 and extends past the left wall to x≈−200, overhanging on carved brass brackets
  and one large gear (own physics world, so negative x is free).
- Entry: brass chain-lift carries the ball up over the cabinet wall onto the desk.
- Contents: two quill flippers (bottom-right, angled back toward the table, driven by
  the main buttons); 3 rune targets along the top edge (all 3 = Enchantment Complete →
  super jackpot); one unstable-crystal bumper (kick cut to 0 at timer end); the
  Inkwell — a saucer holding ~1.5 s, stamps a glowing seal, worth a rune when lit;
  a quill-rail micro-loop along the outer overhanging edge (ball rides the rim over
  open air).
- Timer 30 s, then flippers dead and the ball drains into a copper return pipe under
  the wall to the left inlane. Sim the deck for juggling traps.
- Camera: main POV camera never widens for the overhang; on transfer, cut to the deck
  close-up framing the whole annex (any aspect), shrunken score pops; cut back on
  return.

## Rules flow

3 crystals or all 3 gear drops → spell mission lit at the Vault · ramp+orbit combos → reactor charge
rises · 3 containment locks → OVERLOAD multiball · Annex cleared → super jackpot.

## Flipper designs

- Main pair — Clockwork Flippers: polished oak bats, brass gear hubs with gears that
  visibly spin on each flip, glowing rune on the striking edge, copper rivets, steam
  puff + whirr/hiss layered per flip.
- Side flipper — The Mechanical Gauntlet (right wall): articulated brass arm and hand;
  fingers flex and wrist pistons compress on the flip (vertex bend; collider stays a
  plain flipper capsule). Angles picked in the node sim like Volcano's severed-hand
  numbers (start from rest 228 / up 165 / len 66, sweep, read the exit-angle
  histogram until it points at the annex lift lane).
- Annex pair — Quill Flippers: enchanted silver quills, glowing blue ink dripping and
  trailing on flips.

## Immersion FX (named)

1. Reactor charge engine — master energy level: orb plasma speed/brightness, hum
   pitch and arc frequency rise with progress; overload blackout → multiball.
2. Rune guidance — glowing ink flows along blueprint lines from flippers to the lit
   shot (animated glow-map flow; replaces arrow inserts).
3. Real potion liquid — bubbling transparent green vat; splashes when the ball
   passes; drifting bubbles and steam.
4. Arc lightning bumpers — arcs jump between the three coils on hits + shockwave
   ring, kicker snap, per-bumper-pitched ZAP.
5. Clockwork dragon — head follows the ball, steam snorts, wings + roar at mission
   start (banner card, no camera move), claw-snatches the ball at the Vault scoop.
6. Floating grimoire — hovers with flapping pages; slams shut to catch the ball at
   mission start.
7. The orrery — spins faster as the bonus multiplier grows.
8. Steam & spark particles — vents puff on sling kicks; gear drop targets shed
   golden sparks.
9. Lighting states — warm candle vs cold blue arc light; mission GI dims to runes,
   crystals and reactor only (swap lights, ≤8 total).
10. Workshop sound bed — ticking clocks, bubbling retorts, gear whirs, distant
    thunder, panning with ball x; all synthesized Web Audio.
11. POV realism — glass-reflection ghosting, dust motes in volumetric beams, nudge =
    shoulder-shove camera jolt + table mm jolt.
12. Enchanted ball — after a containment lock, glowing blue runes orbit the chrome
    ball and fade over ~5 s (reflectivity kept).
13. 3D score & banners — brass-engraved extruded digits on a riveted copper panel,
    floating 3D score pops, gold banner cards.

All particles instanced single systems; ripples/arcs shader-only; smoothness rules
hold (≤8 lights, 1024 shadow map, adaptive quality, dt clamp).

## Stages

1. Concept — DONE (concept-v1.jpg, concept-v2-annex.webp).
2. Engine — layout.js, 1200 Hz physics (Volcano feel numbers + outlane fix),
   standing-POV camera, nudge/tilt, annex deck + gauntlet side flipper (sim-tuned),
   synthesized sounds; bot-sim drains/outlanes/annex traps before showing.
2. Engine — DONE (preview: https://claude.ai/artifact/MNRL589nxJ6RoZb4gzhGkV).
3. Art — DONE 2026-12-07 (round 2 art kit + back panel + storm video in the game).
   Prompts and layout guides in stage3/ (PROMPTS.md,
   guide-playfield.png, guide-annex.png, drawn from layout.js by sim/guides.mjs).
   Noam runs: P1 playfield 9:16, P2 annex deck 1:1, P3 back panel 3:2, optional P4
   animated window loop. Then: fit each picture to the layout (overlay check, warp
   with OpenCV if Gemini drifted), inpaint stray objects and fake text, crisp blueprint
   lettering (shot names, title in the cartouche) drawn in code, glow map from the
   cyan/blue/violet ink for the rune-guidance flow, wire into world.js, screenshots in
   portrait and landscape, republish the preview.
4. 3D dressing + creature — IN PROGRESS. Noam: every object highly detailed and as
   realistic as possible, side bumpers (slingshots) included. Prompts in
   stage4/PROMPTS.md:
   - A1–A5 seamless material photos (brass, copper, walnut, blackened iron, leather)
     → textures + normal/gloss maps made in code.
   - B1 360° dark workshop panorama → reflections for metal, ball and glass.
   - C1–C6 hero objects (dragon, grimoire, reactor cradle, coil bumper, boiler,
     orrery) → image-to-3D on Higgsfield (paid: quote first), textures recompressed.
   - D1 slingshot cover art; slingshots rebuilt in code (rubber rings, posts, kicker
     arm, screws), exact physics shape kept.
   - Code side: real glass (transmission) for the orb, vat and tubes; contact
     shadows; bevels, rivets and screws on procedural parts; dragon animated by
     vertex shader (head follows the ball, steam snorts, wings and roar at mission
     start). Performance budget kept (≤8 lights, adaptive quality).
   - 2026-12-07: all 13 Gemini pictures in (art/stage4). DONE: photographic brass,
     copper, walnut, iron and leather surfaces (triplanar + photo bump, src/surfaces.js),
     workshop panorama reflections, real glass orb and vat, slingshots rebuilt (iron
     body, smoked-glass art plate with glowing lightning, black rubber loop, kicker blade).
   - DONE 2026-12-07: image-to-3D for C1–C6 on Higgsfield with Hunyuan3D v3 (Normal, 40k faces,
     PBR, 19 credits each = 114). Higgsfield's own guide reports Tripo failing, so it was not used.
     Raw GLBs were 37–56 MB each (4096² PNG textures); gltf-transform cut them to 2.2 MB in all
     (simplified meshes, WebP 512–1024 textures, meshopt). src/models.js loads them, and each
     replaces its procedural stand-in: coil bumpers (plasma core kept, flashes on hits),
     reactor cradle (glass orb in its claws), orrery floating and turning above the orb,
     hovering grimoire, steam boiler, and the dragon on top of the backbox.
     Pictures: stage4/models-*.png.
   - 2026-12-07 lighting (Noam: "too dark to play", then "lamp-like lights"): the table
     is lit by two warm overhead lamp pools (spotlights high over the player's end, so
     their mirror spot on the glossy playfield stays off screen in both camera views),
     with three brass lanterns on the side rails as the visible source; the room stays
     dark in dim moonlight. The reactor, nest and annex lights now really light their
     areas (decay 1 in mm units). Coil-bumper hits flare the violet nest light.
     Dark scenes during spell missions (and tilt): the lamps and lanterns go out and the
     room drops to ~16%; only the ball (a pale glowing pearl carrying its own light) and
     the glowing flippers stay bright. Pictures: stage4/lamps-*.png/jpg, dark-scene-portrait.png.
   - 2026-12-07 fixes after Noam's play test:
     - Models on the artifact page: its CSP forbids fetching data: addresses (connect-src),
       so the loader failed there. The GLBs are now packed with quantize instead of meshopt
       (3.7 MB). The page decodes the GLB bytes itself and parses them, and textures load as
       <img>, so nothing is fetched. The start card shows "models n/6" and any failure reason.
     - Smoothness: the reactor orb and potion vat glass no longer use transmission, which
       re-rendered the scene for the view and the mirror. The mirror refreshes every other
       frame, sharp screens start at 1.5x, and adaptive quality reacts sooner.
     - Dragon: it was perched above the frame on the backbox. It now sits on the cabinet's
       upper-right corner (238 mm long), facing the table, in view in both cameras.
     - Inlane to flipper: the flipper's top edge sat ~2 mm above the inlane line and kicked
       the ball sideways at the handoff. The main flippers moved 6 mm down (y 108 → 102), and
       the ball now rolls onto the bat (impact 258 → 120 mm/s). The shot map (sim/shots.mjs)
       is unchanged for the ramp, orbits and saucer.
   - 2026-12-07 camera and dragon (Noam: follow view "makes my head spin"; "lower the angle
     on PC and a lot on mobile"; dragon "very big, lurking behind the minigame at the left"):
     - Follow view: no zoom and no sideways drift. It only slides along the table over a short
       range, through a dead zone, on a slow critically damped spring (max 0.38 m/s, 1.2 m/s²).
       Back at the flippers for multiball and when the ball heads down. Bot measurement over
       6 games: travel 422 → 151 mm/s, peak speed 6 → 0.38 m/s, flippers off screen while the
       ball is near them 20% → 0%.
     - Camera elevation 35.6° → 28° on wide screens, 53° → 34° on phones. Phones frame the
       playfield and let the outer cabinet edge go off screen. The landscape Annex close-up
       keeps 35.6° (lower, it sits inside the cabinet). ?elevL= / ?elevP= / ?fz= for trying.
     - Dragon: 714 mm long, rising from behind the Annex and facing the table, with the
       statue plinth clipped away. Wide screens keep its head in frame (the table shrinks a
       little). On phones it shows in the Annex close-up. Pictures: stage4/camera-before-after-*.jpg,
       dragon-annex-closeup.jpg.
   - 2026-12-07 speed (Noam: "the ball hardly moves", 18 fps on a Windows laptop, Chrome; phone
     fine but softer): full sharpness again at start, and a slow machine steps down only, never
     back above a level that was too slow (no back-and-forth). Steps: resolution to 1x, bloom
     off, then a lite scene (one shadow map instead of two, small parts cast no shadow, no
     clearcoat gloss, ramp glass a little stronger), switched only when no ball is moving
     (shaders rebuild) and remembered on the device (?lite forces it, ?full forgets it).
     Lite cuts a frame from ~760 to ~450 draw calls. The I readout also names the graphics
     chip and warns when the browser draws in software.
   - 2026-12-07 cause found: Noam's laptop reads "Microsoft Basic Render Driver", Windows'
     software drawing (no graphics chip in use), 10 fps. The start card now says so when it
     happens, with the fix (Chrome graphics acceleration, or the graphics driver). Lite is
     remembered per graphics chip, so a fixed machine starts full again. Speed test (key B on
     the start screen, or ?bench): times each feature on the player's own machine, uncapped,
     with a 1-pixel read to wait for the chip, and shows a table to send back.
   - 2026-12-07 result: with the graphics driver fixed, Noam's laptop (AMD Radeon 840M) draws a
     full-quality frame in 8-9 ms at 1.5x (GPU 7.6 ms; biggest parts: models 2 ms, bloom
     1.7, dragon 1.5, shadows 1.5). In play: 60 fps at quality 1.50x. Nothing cut.
   - 2026-12-07 brightness at full quality (Noam: "somewhat too bright"): exposure 1.2 → 1.0,
     bloom strength 0.7 → 0.5 (threshold 0.85 → 0.88), ramp glass dimmer (env 0.35 → 0.25),
     playfield ink glow 0.85 → 0.7. Picture about 18% darker on average, half the glare.
   - 2026-12-07 follow view (Noam: "the ball runs down and the camera misses it"): the
     camera may sit no higher than keeps each ball, and a falling ball's spot 0.4 s ahead,
     150 mm above the screen's bottom edge; above that it comes down with the ball (≤ 9 m/s²),
     brakes firmly at the flipper view and never goes below it. Camera sim, 6 bot games:
     flippers off screen while the ball is near them 19% → 0%, ball off screen 1.2% → 0.1%,
     travel unchanged (41 mm/s).
4b. Story and minigames (Stage B, plan for Noam's yes, 2026-12-07): doc at
   https://claude.ai/artifact/SjwFkwytgjoxd2MjGp64Yj. The apprentice restarts Isadora
   Gearhart's frozen workshop with Cinder, the clockwork dragon guardian: 8 chapters in
   3 acts (spinner, ramp, orbits, Midway Derby, Annex runes, potion recipe, dark table,
   reactor multiball), then the Stillstorm finale (coil charging moved there). Eight diary
   pages carry the story. ~33 English voice lines, 12 new sound effects (Stage D, quote
   first). Noam decided: Story mode (saved) + Arcade mode (chapters 1-8 in order until the
   game ends), 8 chapters, two-line cards, Midway Derby as chapter 4 played as the REAL
   Derby in a video mode inside the table (Noam's choice): ball held in the Vault, camera
   cuts to a derby screen on the back panel, left flipper stops the aim arrow, right
   flipper rolls; 1st place wins the page. The Derby's code (derby-standalone-app branch,
   derby-app/src/main.js, three 0.170 like the table) becomes a start/stop module; the
   pinball scene stands still meanwhile (no shadow or mirror redraw). Open: the inventor's
   name (Isadora Gearhart proposed).
4c. Stage C step 1, chapter engine (2026-12-07): src/story.js holds the 8 chapters and the
   finale (goal steps, time, reward, story lines, diary pages). The Vault starts the current
   chapter (title banner + two-line story card, no camera move); a win returns a diary page
   (banner, diary card, page marker in the score panel and a glowing parchment page between
   the bottles on the back shelf); a loss says "The page fades" and relights the Vault. After
   chapter 8 the Vault is lit for the finale (2 balls, one retry per game). Story mode saves
   {chapter, pages, done} in localStorage cc-story; Arcade starts at chapter I and doubles
   values after each finale. Start card: CONTINUE STORY / ARCADE, progress line, NEW STORY
   (second tap erases). Stand-ins until their step: Derby = L-A-B lanes ×3, runes and potion
   in any order, Lights Out = any 4 shots, finale heart = any 6 shots. Bot (story started at
   each chapter, 12 games): chapters 2, 6 and 8 never won yet, tuned in step 5.
   2026-12-08 (Noam: "the target of the chapter is not clear"): a GOAL box stays on screen
   all game (landscape: in the dark beside the table; portrait: under the score panel). It
   always says the next thing to do and where on the table: before a chapter, how to light
   the Vault with live crystal / gear-target counts; then "shoot the Grimoire Vault" (blinking);
   during a chapter, the step's shot and its place, progress pips, a timer bar and seconds,
   and "step 1 of 2" for chapters with two steps. The start card explains how a chapter
   works, and the Ink Trial lights the lift when it starts.
   2026-12-08 (Noam: the target should also be visual, at the start and during each chapter):
   light beacons, no camera move. Every shot to make next carries a beam of light, a ring
   rolling out on the playfield and a bobbing arrow: soft gold over the crystals and gear
   targets before a chapter, bright gold over the Vault when it is lit, then the chapter's
   own shots (cyan; orange in Lights Out; violet in the finale), with the Annex runes once
   the ball is up there. The beams flare up tall for ~2.6 s when a chapter or a step
   begins (while the Vault holds the ball), then keep pulsing until the shot is made.
   2026-12-08 (Noam: "too many aid marks"; camera aim at the chapter start, glowing circles,
   just the progress text): beams, arrows and the GOAL box removed. Glowing circles (ring, soft
   glow, outward wave) mark the targets. At a chapter start the camera glances at its targets
   while the Vault holds the ball (0.7 s in, hold, 0.7 s back; the target framed low, clear of
   the title banner; Cinder's card waits until after). The score panel shows only the progress,
   e.g. "RAMPS 1 / 3 · 39s", "CRYSTALS 2 / 3", "VAULT LIT".
   2026-12-08 magic zaps (Noam): a coil-bumper kick opens a spinning rune circle over the coil's
   crown, flashes the crown, strikes the ball with a forked bolt, glitter rises and the ball
   flares violet; the sound adds a crackle, a rising shimmer and two bell sparkles. A slingshot
   kick (the kickers above the flippers) crackles lightning along its rubber, throws gold
   sparks, and the big magic circle between the slings flares and turns; the sound adds a swish,
   a crackle and a bell. The Annex crystal bumper zaps too.
   2026-12-08 balance (Noam: chapter 1 rate felt too low): bot, 80 games: 60 spins in 45 s was
   won 34% (a clean left orbit gives ~18-21 spins, so 60 needs ~3 clean shots). Now 40 spins
   (~2 clean shots): won 53%.
4d. Stage C step 2, the Midway Derby and the machines waking (2026-12-08):
   Chapter IV is a video mode. The Vault holds the ball, the chapter title shows for 1.6 s over
   the stilled table (no camera glance), the screen cuts to black and opens on "Isadora's
   Midway Derby" inside a brass screen frame. src/derby/derby.js is a start/stop copy of the
   standalone Midway Derby (derby-app on branch claude/derby-standalone-app; that app and the
   Puzzle Break copy apps/web/public/derby.html are unchanged): same lane, holes, six horses,
   rivals Biscuit, Comet, Dandy, Pepper and Sunny at Normal, Walk 1 / Trot 2 / Gallop 3, gold
   ring +1, hot streak, first to 15 steps; same crowd, cheer, gasp, groan, roar and race-caller
   recordings with captions. It draws with the table's renderer (own scene and bloom) while the
   pinball scene stands still: no physics, timers, shadow or mirror redraw. Controls are the
   app's one-button mode: the arrow swings by itself, a flipper (or Space / Enter, or a tap on
   either half of a phone) stops it, the power bar fills, a flipper rolls. The result card
   returns to the table on a flipper press or after 7.5 s: the screen cuts back and the Vault
   lets the ball go with a 5 s ball save. 1st place returns page IV + 250K; 2nd 100K and 3rd
   50K, and the chapter stays lit (4th to 6th: stays lit). Art and sounds about 1.3 MB.
   Bot sim: the race is not simulated, a place is drawn (1st 50%). The attract show skips it.
   2026-12-08 (Noam: "play the Midway Derby exactly as originally played"): the race now uses
   the app's own controls instead of the flipper one-button mode: the slingshot drag (press
   anywhere, pull down for power, aim left or right, let go; the hand hint shows it at GO) or
   the keyboard (← → aim, ↑ ↓ power, Enter or Space rolls), with the app's help lines. A
   flipper, Enter or a tap only leaves the result card.
   Machines wake for chapters I to IV (src/world.js buildWake): asleep they stand frozen in
   the Still; a returned page wakes its machine with a burst and it stays awake for the game,
   and in story mode from the saved pages. I: Cinder breathes again and snorts steam now and
   then, the astrolabe spinner glows gold (brighter as it spins). II: a furnace glow and warm
   light behind the alembic ramp, the glass tube runs orange. III: the orrery turns again.
   IV: the winner's rosette hangs on the back panel. (Cinder's eyes and head follow come with
   his growth in step 4.)
   2026-12-08 fix (Noam: after the kickback fires, the left gutter is still closed): the slanted
   left-outlane deflector was a solid wall right above the kickback, so every kicked ball hit
   it and dropped back into the gutter (3 of 3 in a test). It is now a one-way gate: it still
   turns away balls falling in from above, and the kicked ball passes up through it to the top
   of the table. Bot, 40 games: left outlane drains 36 -> 12, average ball 248 s -> 272 s.
   2026-12-08 test tools (Noam: "a bypass just to be able to test the levels"): a TEST TOOLS
   switch on the start card (remembered on the device, or ?test). On: a START STORY AT row
   picks the chapter (I-VIII, F; the pages before it count as found), and during play a small
   TEST box (bottom left) has START (begin the current chapter at once, no Vault) and WIN (win
   it; on the Derby, win the race). Keys J and K.
4e. Stage C step 3, chapters V to VIII (2026-12-08):
   V Ink Trial: the lift lights; on the Annex one rune blinks and only that one counts, in a
   random order per try (runes made stay lit; a wrong rune: banner WRONG RUNE and a buzz). The
   beacon marks only the blinking rune. VI Potion of Seeing: the three crystals turn ruby,
   emerald and sapphire; the vat liquid takes the colour needed next and that crystal blinks
   (beacon in its colour, progress "RUBY NEXT · 1 / 3"); a wrong colour starts the recipe again
   (banner, buzz); then the vat turns gold and the ramp pours. VII Lights Out: the darkest
   scene; Cinder breathes a jet of fire from his snout to one of six shots (ramp, either orbit,
   reactor, Vault, crystals), small flames dance there, and only that shot counts; each one
   made moves the flame. 4 to win. During it the Vault saucer does not start a chapter.
   VIII Reactor Restart: unchanged (3 locks, OVERLOAD multiball, 3 jackpots).
   Machines waking for V to VIII: V the Annex runes stay softly lit and the quills trail ink as
   they swing; VI the vat bubbles violet, more and faster, and hidden writing glows round the
   magic circle ("the key sleeps in the storm · wake them all and the vault will open · I.");
   VII the side lanterns stop sputtering and burn steady; VIII the reactor plasma runs at full.
   New sounds: a wrong-choice buzz and the flame whoosh (synthesized).
   Bot sim (20 games from each chapter, the bot does not aim): V 5 of 32 tries, VI 1 of 47,
   VII 0 of 39 (19 lit shots counted in 10 games), VIII 0 of 24. Balance is step 5.
4f. Stage C step 4, Cinder's growth, the wing save, the Stillstorm and the ending (2026-12-08):
   Cinder is one mesh, so his head, neck and wings move in the vertex shader (world.js
   rigDragon): in his own frame the head and neck turn about the neck base, and each wing turns
   outward about the back. Growth stays for the rest of the game (from the saved pages):
   I his eyes glow blue and his head follows the ball (within about 35° either way; he looks
   at Lights Out's target while he breathes fire and at the storm's heart in the finale);
   IV the gears in his chest glow like a furnace; VII a pilot flame flickers at his snout;
   VIII his wings spread and beat slowly.
   Wing ball save: once per chapter (refilled at each chapter start and each game), once Cinder
   is awake, a ball heading down an outlane is saved when it is the only ball in play, no ball
   save is running and (on the left) the kickback is not lit: his wing glows gold, a burst of
   gold at the outlane, banner CINDER'S WING, "Got you!", and the ball comes back to the plunger.
   The Stillstorm: 2 balls, 90 s. 10 coil hits; then the storm's heart, a beating violet light,
   hovers over one of five shots (ramp, either orbit, reactor, crystals) and hops to another
   every 4 s (lightning between the two spots; a heartbeat sound; it flickers in its last
   second). Each strike: 100K, Cinder breathes fire at the storm over the back wall, and the
   heart hops at once. 6 strikes, then the Vault for the final blow. Cinder rises over the
   Annex with his wings half open for the whole finale.
   The ending (11 s, the table stands still): a white burst in the storm window and thunder,
   the clocks spin up and settle to time, the last ball flies from the Vault into Cinder's
   claw, the grimoire opens wide and Isadora (a figure of light in a tall hat with goggles,
   holding a gear-topped staff) rises out of it in a column of gold with pages of light
   swirling; Cinder roars steam; "You found every page. Thank you, Conjurer." and banner
   A NEW CONJURER. Then the ball comes back with a 6 s ball save and the chapters start again
   (arcade: values doubled). Bot sim, 20 games from the finale: 25 tries, no win yet (the bot
   does not aim; 23 heart strikes in 10 games), balance is step 5.
4g. Stage C step 5, balance (2026-12-08):
   An "average player" bot (sim/bot.mjs AVERAGE; src/bot.js gained cradling and aiming, off for
   the attract mode): it misses 8% of flips, catches the ball on a raised flipper half the time,
   lets it roll and flips when it reaches the spot that best feeds the shot it wants, with a
   little aim error. Where a flip sends the ball comes from sim/shotmap.json (about 140 test
   flips at each of 20 spots on each flipper). sim/balance.mjs measures it: `try <ch>` plays
   one real try of a chapter (OVR env tries other counts and clocks), `story` plays whole
   stories game after game.
   The first pass found the clocks were not the real problem: a player only got 0.3 to 1.3
   tries at a chapter in a game. Rule changes for that:
   - winning a chapter lights the next one at once (the Vault is lit again);
   - while the Vault is lit (and in the finale's last step) the drop targets in front of it
     go down, so the Vault is open;
   - a drained ball pauses the chapter instead of failing it: the clock waits and the chapter
     goes on with the next ball (banner THE CHAPTER WAITS); the last ball and the Derby still
     end it;
   - Potion of Seeing: the crystals cannot be aimed one by one, so the recipe in a fixed order
     became "a colour into the vat" (any crystal), then the ramp to pour;
   - Lights Out: if the lit shot is not made in 10 s, Cinder lights another;
   - Reactor Restart: its own lock count starts the overload.
   That still left about 10 games for the story: a bot game is only about 2.5 minutes in
   play, and about 90 s of it went on lighting the Vault. So in Story mode:
   - every game begins with the chapter lit;
   - a lit chapter opens by itself after 8 s of play (AUTO_START; the score panel counts it
     down) unless the Vault is shot first. Not the Derby, which needs the ball in the Vault.
   Arcade keeps lighting the Vault with 3 crystals or 3 gear targets.
   Counts and clocks now (bot win rate a try, 60 tries a value; at that size a rate moves
   about ±7 points from run to run):
   I 40 spins / 45 s (85%, kept easy: it teaches the table); II 1 ramp / 60 s (47% at 50 s);
   III 3 orbits / 70 s (52%); V 3 runes / 110 s (about 40%: getting up the lift is the hard
   part, more time barely helps); VI a crystal, then the ramp / 115 s (about 35%: the crystal
   pocket is the hard part); VII 2 lit shots / 85 s (57%); VIII a lock, then 2 jackpots /
   100 s (+20 s at the overload, 45-67%); finale 6 coils, the heart twice (it hops every 8 s),
   the Vault / 135 s (42%). The Derby is taken as 50% (a video mode the bot does not play).
   Whole stories (12 bot players, from a new story): 2, 3, 3, 4, 5, 5, 6, 6, 7, 8 and 10
   games, and one not done in 12 (stuck at Reactor Restart); median 5 to 6, half within 3-5.
   Extra ball (Noam's call, 2026-12-08): in Story each page won adds a ball to the game
   (BALL n / total in the score panel; banner PAGE … RETURNS · EXTRA BALL). Whole stories
   then: 1, 1, 2, 2, 2, 3, 3, 4, 5, 5, 6 and 8 games, median 3: wins bring balls that bring
   wins, so a strong run can finish the story in one game. Tried for comparison, at most one
   extra ball a game: 2, 2, 3, 3, 3, 4, 4, 5, 6, 6, 6, 8, median 4 (7 of 12 within 3-5).
   Noam chose the cap: the first page won in a game gives the extra ball, later ones do not.
4h. Stage D, voices and sound effects (approved by Noam 2026-12-08, about 55-60 credits, at
   most 65): Higgsfield (its CDN is reachable from the container; Cadabra's is not), Eleven v4
   for 41 lines (20 chapter lines, 5 story lines, 8 callouts, 8 diary pages), Mirelo for about
   14 sound effects in two takes each; the in-game treatment (Cinder's rasp and steam,
   Isadora's distant echo, the Still's cold reverb) is Web Audio. Steps: auditions, recording,
   in the game.
   Step 1, auditions (4.83 credits): one line per role in 3 preset voices each (Narrator:
   Arthur, Helena, Alistair; Cinder: Barrett, Bram, Orion; Isadora: Imogen, Elodie, Celine;
   the Still: Vesper, Onyx, Caspian, with a [whispers] tag). Raw clips in
   art/voice/auditions; a listening page (plain and with the in-game effect, picks) published
   as the "Clockwork Conjurer voice auditions" artifact. Higgsfield runs 2 jobs at a time.
   Noam's picks: Narrator Alistair, Cinder Orion, Isadora Elodie, the Still Onyx.
   Step 2, recording (34.4 credits: voices 12.9, sound effects 21.5 at 0.25 a second): all 41
   lines of art/voice/script.json in art/voice/lines/<key>.mp3 (the 4 audition clips that
   were already script lines reused), 14 sound effects in two takes each in
   art/sfx/takes/<key>_a|b.mp3. A listening page (every line with its effect, play a section,
   Redo boxes, take A or B per effect, clips loudness-matched: voices -16 LUFS, effects
   -18 LUFS, mono 64k) published as the "Clockwork Conjurer recordings" artifact for Noam's
   choices. Stage D so far: 39.2 credits.
   Noam's takes: chapterStart A, pageReturn B, windKey B, furnace B, ice B, quill B, potion B,
   lanterns B, heartbeat B, storm B, stormBreak A, snort A, growl B, roar A; no line redone.
   Noam then asked for urgency in the right moments and quiet suspense elsewhere, and music
   for the different moments (approved 2026-12-09, Stage D may go past 65). Three sound levels
   in the game: quiet suspense (no chapter, ball in the lane, chapter openings, diary pages,
   Lights Out: music almost gone, slow tick, low hum), play (a chapter running), urgent (last
   15 s, one shot left, last ball, the finale's heart open: faster louder music, faster tick,
   a callout); everything ducks under a voice; a separate Music switch. Six tracks planned:
   workshop 60 s, chapter 60 s, hurry 30 s, Lights Out 45 s, Stillstorm 60 s, ending 30 s.
   Audition and urgent lines (8.3 credits): the same 20 s chapter piece from ElevenLabs Music
   v2.5 and Sonilo in art/music/audition; 4 new Cinder lines (hurry, tenSec, oneMore,
   strikeNow) and 10 urgent re-takes (Eleven v4 tags [urgently], [excited], [shouting]) in
   art/voice/urgent. Published as the "Clockwork Conjurer urgency and music" artifact.
   Stage D so far: 47.5 credits.
   Noam chose Sonilo; keep the first recording of ch2start, ch3start, ch7flame, ch9strike,
   jackpot; urgent for ch4start, ch8start, lastBall, wing, overload; no redo.
   Music (35.7 credits): the six tracks in two takes each in art/music/takes (Sonilo gives AAC
   at -14 LUFS); art/music/loop.py makes each a seamless loop (the last 1.5 s fade into the
   first 1.5 s, -4 dB, 80 kbps; the ending is not looped). Published as the "Clockwork
   Conjurer music" artifact for Noam's takes. Stage D so far: 83.2 credits.
   Noam's music takes: workshop A, chapter A, hurry A, lightsOut B, storm A, ending B.
   Step 3, in the game (no cost): art/prep-sound.sh makes src/sound (the chosen lines and
   re-takes at -16 LUFS mono 48 kbps, effects at -18 LUFS, the music loops; 4.1 MB, the build
   18 MB) and src/sound/index.js. src/sound.js shares the table's AudioContext and decodes
   every clip after the first tap (the workshop music and opening line first, then effects,
   voices, music). Voices: one at a time with each speaker's treatment; story lines queue,
   callouts are dropped while someone talks or within 6 s of the same call. Any voice ducks
   the music (x0.35), the table (x0.5) and the effects. Triggers (main.js): a story text
   plays its line (LINE_OF, from the script); a won page plays the chapter's win line, then
   the diary page; chapter VII adds "Stay close to my flame!"; banners SKILL SHOT, JACKPOT,
   ENCHANTMENT COMPLETE, HEART (the finale's heart: "Not tonight. Strike its heart"); the
   overload, tilt, danger (tiltWarn), last ball and game over; "One more!" with one shot left
   in a chapter's last step, "Now! Strike the heart!" with one strike left, "Hurry" at 15 s
   left, "Ten seconds!" at 10 s. Effects: chapterStart on a chapter opening (the synth roar
   when not decoded yet), the storm under the finale's opening, on a won page the chapter's
   machine (windKey, furnace, ice, quill, potion, lanterns, heartbeat), Cinder's roar and
   pageReturn; quill on each rune; growl on a drain; snort while the ball waits in the lane;
   stormBreak and the roar at the ending. Music (soundNow, each frame): workshop when no
   chapter runs (quiet; play on the last ball), chapter / lightsOut / storm in a chapter,
   hurry instead of chapter when urgent (the last 15 s, one shot left, the storm's heart),
   ending for 34 s after the story; quiet while a chapter waits for the next ball; no music
   in the Derby; the workshop clock ticks every 1 s, 0.5 s when urgent, 0.25 s in the last
   10 s. Music levels 0.2 / 0.38 / 0.6. A MUSIC switch beside SOUND (remembered).
   Mix set by ear with Noam (2026-12-09): music as recorded; table synth master 0.5, recorded
   effects 0.45 (0.3 under speech); voices 0.48. Isadora has no repeating echo, only a soft 1.1 s
   room, so her words stay clear. Clips are unpacked with atob, never fetch(): the artifact page
   may not fetch its own data: addresses, and with fetch nothing played there.
5. Integration — into Puzzle Break (apps/web/src/games + packages/engine), preview as
   claude.ai artifact; Netlify only when Noam says.

   Stage 5 plan (2026-12-09, waiting for Noam's yes). The app with the other tables lives on
   branch claude/crowns-wooden-tray: each table is one page in apps/web/public run in a frame
   (PinballPage), listed in games/pinball/pinball.ts, and posts {source, type: over|new|exit,
   score, level} to the app, which sends the score to Supabase (pinball_scores, contest).
   5a. Merge claude/crowns-wooden-tray into this branch; check the app builds and tests pass.
   5b. Table side: ?level=easy|normal|hard sets the slope (gravity 0.82x / 1x / 1.15x, normal is
       today's tuning; bot sim each level). In a frame: a Back to games button, and the
       over/new/exit messages with source 'clockwork-conjurer'. Best per level in cc_hi,
       cc_hi_easy, cc_hi_hard. Both Story and Arcade games count.
   5c. Site build: the 17.9 MB single file is too slow for a phone (the other tables are 1.3 to
       5.3 MB). public/clockwork.html holds the table and models (about 8 MB); music, voices
       and the Derby mode come from public/clockwork/ after the table is up. The artifact
       preview keeps its single file.
   5d. App side: table 'clockwork' (db 'clockwork', brass colour, How to play text), routes
       /arcade/clockwork/:level, the Speed & skill shelf box and sheet, Rankings and Profile.
   5e. Shelf pictures (thumb and hero) from in-game renders, free.
   5f. Migration 0017: game_id 'clockwork', table check, starting pars from the bot sim.
       Applied to the live database only at go-live, with Noam's yes.
   5g. Preview the whole app as a claude.ai artifact (the static build); online scores are off
       there. Netlify only when Noam says.
   Built 2026-12-09: levels measured with the average-player bot (40 games each): Easy 62% of
   chapters won, median 3.8M; Normal 62%, 4.1M; Hard 49%, 3.2M (the bot has no reaction time,
   so it gains little from Easy's slower ball; people will). Site files: clockwork.html opens with
   a 5.2 MB script, then three.js, models, sound and the Derby arrive as separate parts (npm run
   app copies them into apps/web/public). Shelf label 'Conjurer' (Clockwork is cut off on phones
   under 390 px). App preview: https://claude.ai/artifact/8hGgtxnZGqowVc9uy5MXLL. Migrations
   0017/0018 are written, not applied. Go-live steps: apply them, build:static + inline.py into the
   netlify-site branch with the table pages, deploy.
   LIVE 2026-12-09 (Noam: "publish to Netlify"): migrations 0017/0018 applied to Supabase
   (checked: a par game on Normal earns 200), netlify-site 9b98f4d deployed to
   https://puzzle-break.netlify.app (deploy 6b196a58). The live build needs apps/web/.env from
   .env.example, or the app ships offline.
   Fixes after Noam played it (live, netlify-site a52f305): every sound stops on Back to games
   and while the page is hidden; SOUND and MUSIC switch within 0.25 s; chapter I was won in one
   or two orbit shots (40 spins in 45 s), now 120 spins in 60 s (bot wins 48%).
   Phone fixes (live 2026-12-10, netlify-site 8cf929b, deploy 6b1a88a4): in portrait the buttons
   stand in one column at the top right (they covered the left return lane); Cinder takes a phone
   pose, 25% bigger, head and neck over the Annex on the left (wide screens keep the old pose).
   Chapter intro: the table stands still (balls and clock) while the camera glances at the
   targets. Containment (Noam chose A): shut until the reactor's charge is full (bumper .02, ramp
   .34, orbit .25, a shut hit .12, fade .003/s); open = pulsing blue ring, one lock, then shut
   again; 2 locks start Overload. Bot (40 games, before -> after): multiball 0.7-0.8 -> 0.1-0.3 a
   game; chapters Easy 39->32%, Normal 51->45%, Hard 39->30%; median scores 35-45% lower.
   Live 2026-12-10 (netlify-site c66b53f) with migration 0019: starting pars 1.2M / 1.0M / 0.8M.

Each stage waits for Noam's yes.

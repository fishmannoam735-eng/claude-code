# FLESH ALTAR — horror pinball table (PARKED, approved concept direction, build later)

Status: Noam reviewed this plan on 2026-12-06 and asked to keep it aside for later.
Camera: standing human POV (eye height ~170 cm behind the lockdown bar, pitch ~38° down
the 6.5°-tilted playfield, ~55° vertical FOV, fixed during live play per the pinball rules).
Art: Gemini-generated (Noam runs the prompts and delivers pictures/video).

## Theme

The playfield is a living organism: stretched pale skin under the lacquer with veins that
pulse and glow, ramps of curved rib bone, a huge wet beating heart as the central toy,
eyes embedded in the playfield that track the ball, a skinless ghoul rising from a pit.
Candles, rusted surgical tools and hooks on the apron. Bumpers are translucent boil domes.

## Layout (table mm, width 520, length ~900, flippers y≈68; Volcano outlane fix built in)

Six shots fanned left → right from the flippers:

1. Vein Loop (left orbit) — through a spinner, around behind the heart, exits to the
   top lanes or through to the right orbit (loop combo).
2. Ghoul Pit scoop (back-left) — guarded by 3 "rib" drop targets; mission start,
   ghoul-grabs-ball animation.
3. Mortuary lift (upper-left) — entry lane + visible wire lift to the mini deck.
   Entry via the severed-hand side flipper toss (sim-tuned) or a lit diverter off the
   Vein Loop. Zone trigger, not a line crossing.
4. Aorta Lock (center) — saucer in front of the heart; holds 3.3 s, kick 650.
   Three locks → CARDIAC ARREST multiball.
5. Rib Ramp (right-center) — bone ramp onto a Catmull-Rom wire rail (max h ~46) across
   the back wall, dropping into the LEFT inlane (ramp → pit/lift combo).
6. Gullet (right orbit) — feeds the boil-bumper nest from the top; soft plunge skill
   shot parks on a "Throat" rollover.

Also: E-A-T rollover lanes at the top (lane change on flippers); 3 eye standup targets
mid-left; "Stitch" kickback on the left outlane (earned); plunger lane on the right wall.

Mini playfield "The Autopsy Slab" (raised deck h≈22, own physics world): small flipper
pair on the main buttons, one "tumor" bumper (kick cut to 0 at timer end), 3 targets
(BONE SAW / HOOK / SCALPEL), 25 s timer, drain tube to the left inlane. Clearing all 3
= "Dissection Complete" → lights the Ghoul mission jackpot.

Rules flow: 3 eyes → pit mission lit · ramp+orbit combos → heart BPM rises ·
3 aorta locks → multiball · Autopsy Slab cleared → super jackpot.

## Flipper designs

- Main pair — Bone Flippers: carved femur bats, cracked ivory, stitched-leather wrap at
  the base, rusted iron hinge plates, bone-white rubber. Veins glow red while powered;
  wet creak + dust puff layered on each flip.
- Side flipper — The Severed Hand (right wall, mid-table): mummified forearm bolted to
  the wall, the hand is the bat, fingers curl on flip (vertex bend; collider stays a
  plain flipper capsule). Angles picked in the node sim (start 228/165, len 66, sweep
  timings, exit-angle histogram aimed at the Mortuary lane).
- Mini-deck pair — Scalpel Flippers: chrome scalpel blades, bone handles, blood-smeared
  tips, sickly green under-glow.

## Immersion FX (named)

1. Heartbeat engine — master BPM drives sub-bass thump, red GI pulse, ≤1 mm POV camera
   pulse; BPM climbs with progress; at lock 3 it races, flatlines (long beep, lights
   drop), then multiball erupts.
2. Vein guidance — glow crawls through the painted veins from flippers to the lit shot
   (animated glow-map flow) instead of arrow inserts.
3. Living skin — displacement ripple ring under the rolling ball; skin flinches around
   bumper/sling hits.
4. Eye tracking — eyes follow the ball, blink at random, slam shut on TILT.
5. Ghoul performance — head tracks ball, rises from pit on mission start (banner card,
   no camera move), roar with jaw + glow flare, hand drags ball into the scoop.
6. Heart toy — visible beat, swallows ball into the aorta tube on lock, bursts on
   multiball with red flood + droplet spray.
7. Gore particles — boil bumpers squirt dark droplets + skin shockwave ring; droplets
   linger as fading decals.
8. Lighting states — flickering candles; mission GI dims to veins/eyes/domes only
   (swap lights, never exceed 8).
9. Binaural whisper bed — whispers pan with ball x, flies near the pit, chains/moans;
   all synthesized Web Audio.
10. POV realism — glass reflection ghosting, faint breath-fog at frame bottom on big
    scares, nudge = shoulder-shove camera jolt + table mm jolt.
11. Bloody ball — after a heart lock the chrome ball carries a thin red smear fading
    over ~5 s, reflectivity kept.
12. 3D score & banners — bone-styled extruded digits, floating 3D score pops, gold
    banner cards (no camera moves).

## Gemini concept prompt (step 1, 16:9 and 9:16)

Photorealistic concept render of a horror pinball machine called "FLESH ALTAR", from
the first-person view of a player standing at the cabinet: eye level 170 cm, looking
down the full tilted playfield, flippers at the bottom of frame. The playfield is
stretched pale human skin under glossy lacquer with dark red veins glowing beneath it.
Layout: two carved bone flippers at the bottom; at back-center a huge wet anatomical
beating heart with a chrome ball-lock saucer in front of it; back-left a dark pit where
a skinless ghoul rises, guarded by three bone drop targets; upper-left a small raised
metal autopsy-table mini-playfield with two tiny scalpel flippers; upper-right a cluster
of three translucent boil-like pop bumpers glowing from inside; a curved rib-bone ramp
on the right rising onto a chrome wire rail that sweeps across the back wall; a
mummified severed hand mounted on the right wall as an extra flipper; three realistic
eyes embedded mid-left in the playfield looking at the ball; three rollover lanes at the
very top; a plunger lane along the right wall. Melted black candles and rusted surgical
hooks on the apron, a mirror-polished chrome ball on the right flipper reflecting red
lamps. Deep red and sickly amber lighting, volumetric haze, reflections on the playfield
glass, dark room. Ultra-detailed, cinematic horror lighting, 8K.

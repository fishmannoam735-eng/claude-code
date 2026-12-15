// The story of THE CLOCKWORK CONJURER (Stage B doc, approved 2026-12-07): eight chapters and
// a finale. Each chapter is a timed minigame started at the Grimoire Vault; winning it returns
// one page of Isadora Gearhart's diary. A chapter is a list of steps, its acts (three a chapter
// since the story pass of 2026-12-12), each a shot to make `count` times (`need` names the shot,
// as rules.js counts it; a 'tour' step asks for each of its `shots` once, in any order). A step's
// `line` is said as it begins; an `order` tour takes its shots in the order given. Chapter I has no clock (time 0): it teaches every lane. Times and counts come from the
// balance pass (Stage C step 5, sim/balance.mjs try): the average-player bot wins about half of
// its tries at each chapter (chapter 1 is kept easier, about 85%: it teaches the table).
// Story pass 2026-12-12 (sim/balance.mjs try, 80 tries): II 40% (wins at about 126 s), III 54% (about
// 103 s); chapter I has no clock; failed (the game ends), it starts again from its first lane.
//
// The finale, the Stillstorm: 6 coil hits call out the storm's heart, which hops to another of
// five shots every 8 s; strike it twice, then the Vault for the final blow.
// Orders drawn at each chapter start (rules.startChapter): the Ink Trial's rune order, the
// Potion's colours (each one once, any order), and the shot Cinder's flame lights in Lights Out (one at a time).

export const CHAPTERS = [
  {
    // the lesson: one lane lit at a time (the four main shots and the lift), each hit once, with no clock and
    // 40 s of ball save after each (about 56% for the average-player bot in one game); then the Vault turns the key.
    // No multiball in this chapter (rules.js: the reactor does not open its Containment)
    n: 1, id: 'wind', title: 'WIND THE DRAGON', goal: 'HIT EVERY LANE · THEN TURN THE KEY', reward: 100000, time: 0,
    steps: [
      { need: 'tour', order: true, each: 'LANE', save: 40, shots: ['orbitL', 'ramp', 'orbitR', 'lift', 'reactor'], count: 5, label: 'LANES', how: 'One lane is lit at a time: hit it and the next one lights, with 40 s of ball save. For the LIFT, toss the ball up-left with the small right flipper. There is no clock' },
      { need: 'vault', count: 1, label: 'THE KEY', hint: 'THE DRAGON IS WOUND · TURN THE KEY AT THE VAULT', line: ['Narrator', 'The gears are wound. Turn the key in the Vault!'], how: 'Shoot the GRIMOIRE VAULT on the left' },
    ],
    beat: 'Cinder has wound down mid-breath.',
    start: ['Narrator', 'Wind the dragon: hit each lane as it lights!'],
    win: ['Cinder', 'Ahh, warm gears. You write like Isadora, apprentice.'],
    page: 'I built Cinder to guard the lab while I work. He snores steam, and he will wake for anyone who carries my letter.',
  },
  {
    n: 2, id: 'fire', title: 'FIRE IN THE ALEMBIC', goal: 'BELLOWS · FIRE UP THE RAMP · THE LANTERNS', reward: 150000, lastTime: 170, actSave: 15,
    steps: [
      { need: 'bumper', count: 6, label: 'BELLOWS', mid: ['Cinder', 'Harder! The coals are waking.'], how: 'Hit the 3 COIL BUMPERS, top right, 6 times: each hit works the furnace bellows' },
      { need: 'ramp', count: 1, label: 'FIRE', hint: 'THE FURNACE ROARS · CARRY THE FIRE UP THE RAMP', line: ['Cinder', 'The furnace roars! Carry the fire up the ramp.'], how: 'Shoot the glass ALEMBIC RAMP, just right of centre' },
      { need: 'tour', shots: ['orbitL', 'orbitR', 'lift'], count: 3, label: 'LANTERNS', hint: 'LIGHT THE LANTERNS · BOTH ORBITS AND THE LIFT', line: ['Cinder', 'Now the lanterns. Carry the fire to each one!'], how: 'Each lantern is lit by the shot beside it: the LEFT ORBIT, the RIGHT ORBIT and the LIFT (the small right flipper)' },
    ],
    beat: 'The furnace is cold.',
    start: ['Cinder', 'The furnace is cold. Work the bellows: hit the coils!'],
    win: ['Cinder', 'Fire at last. Her furnace remembers you.'],
    page: 'The alembic must burn hot enough to melt a single second. Fire alone will not hold it; I need the orbits to count the time.',
  },
  {
    n: 3, id: 'frost', title: 'THE FROZEN ORBITS', goal: 'THAW · ORBITS ×6 · ALIGN THE PLANETS', reward: 200000, lastTime: 130,
    steps: [
      { need: 'spin', count: 50, label: 'THAW', mid: ['Cinder', 'I hear the ice groan. Keep it turning!'], how: 'Shoot the LEFT ORBIT: every turn of the astrolabe spinner melts the frost' },
      { need: 'orbit', count: 6, label: 'ORBITS', hint: 'THE ICE CRACKS · SPIN THE ORRERY WITH THE ORBITS', line: ['Cinder', 'The ice cracks! Every orbit spins the orrery faster!'], how: 'Shoot the LEFT or RIGHT ORBIT (the outer loops). Left, then right within 4 s, counts 2' },
      { need: 'tour', order: true, each: 'PLANET', shots: ['orbitL', 'orbitR'], count: 2, label: 'ALIGN', hint: 'ALIGN THE PLANETS · LEFT ORBIT, THEN RIGHT', line: ['Cinder', 'Line up the planets: the left orbit, then the right!'], how: 'Shoot the LEFT ORBIT, then the RIGHT ORBIT' },
    ],
    beat: 'Frost of stopped time holds the orrery.',
    start: ['Cinder', 'Frost on the orbits! Spin the astrolabe to thaw them.'],
    win: ['Cinder', 'The stars turn again.'],
    page: "The orrery keeps this workshop's time. Stop the orrery and the clock stops too, but only inside these walls. I think.",
  },
  {
    // the Midway Derby (src/derby), a video mode: first the horses are wound (every 10 spins of the
    // astrolabe is a step's head start, up to HEAD_MAX), then a Vault shot holds the ball and the back
    // panel becomes the race. 1st place returns the page; 2nd and 3rd pay DERBY_PAY and the chapter stays lit.
    n: 4, id: 'derby', title: 'THE MIDWAY DERBY', goal: 'WIND THE HORSES · TO THE POST · WIN THE RACE', reward: 250000, lastTime: 120, clockStep: 1, derby: true,
    steps: [
      { need: 'spin', count: 30, label: 'WIND', mid: ['Cinder', 'The horses stamp. More turns, more head start!'], how: 'Shoot the LEFT ORBIT: every 10 turns of the spinner winds your horse one step ahead (up to 5)' },
      { need: 'vault', count: 1, label: 'TO THE POST', hint: 'THE HORSES ARE WOUND · SHOOT THE VAULT TO RACE', line: ['Cinder', 'They are wound! To the post: shoot the Vault.'], how: 'Shoot the GRIMOIRE VAULT. More spins first means a longer head start' },
      { need: 'derby', count: 1, label: 'DERBY', how: 'Race on the back panel, as in the Midway Derby: press anywhere, pull down for power, aim left or right and let go (or ← → aim, ↑ ↓ power, Enter rolls). First to 15 steps wins' },
    ],
    beat: "Isadora's wind-up funfair horses are frozen mid-race.",
    start: ['Cinder', 'The funfair horses froze mid-race. Wind them up: spin the astrolabe!'],
    win: ['Cinder', 'First past the post! The rosette holds a page.'],
    page: 'I took the wind-up horses to the fair today. The crowd cheered so loudly that the Stopclock jumped in its jar. It wants to run. That should have warned me.',
  },
  {
    n: 5, id: 'ink', title: 'THE INK TRIAL', goal: 'THE INKWELL · 3 RUNES IN ORDER · SEAL THE PAGE', reward: 300000, lastTime: 120, order: true, actSave: 30,
    steps: [
      { need: 'drop', count: 3, label: 'INKWELL', how: 'Knock down all three GEAR TARGETS in front of the Vault: the inkwell opens' },
      { need: 'rune', count: 3, label: 'RUNES', mid: ['Isadora', 'Each rune is a word I wrote to bind it. Finish the sentence.'], hint: 'THE INKWELL IS OPEN · UP THE LIFT', line: ['Cinder', 'The ink flows! Up the lift: rewrite her runes, in order.'], how: 'Ride the lit LIFT to the Annex (toss the ball up-left with the small right flipper), then hit the blinking RUNE: the runes count only in the order shown' },
      { need: 'vault', count: 1, label: 'SEAL', hint: 'THE STILL SMUDGES THE INK · SEAL THE PAGE AT THE VAULT', line: ['The Still', 'Ink fades. Everything fades.'], how: 'Shoot the GRIMOIRE VAULT before the clock runs out' },
    ],
    beat: "The grimoire's runes are smudged.",
    start: ['Cinder', 'Her inkwell is shut. Knock down the gear targets!'],
    win: ['Isadora', 'If you are reading this, apprentice, the Stopclock was my mistake.'],
    page: "I wrote the spell's runes in my own ink, in the wrong order. Whoever finds this: the order matters more than the words.",
  },
  {
    n: 6, id: 'potion', title: 'POTION OF SEEING', goal: 'THREE COLOURS · BOIL THE VAT · INTO THE REACTOR', reward: 350000, lastTime: 100, recipe: true, actSave: 15,
    steps: [
      { need: 'crystal', count: 3, label: 'COLOURS', how: 'Hit the coloured CRYSTALS (top-left pocket): each hit pours a colour into the vat' },
      { need: 'bumper', count: 4, label: 'BOIL', mid: ['Cinder', 'It thickens. Smell that? Seeing-root.'], hint: 'ALL THREE COLOURS · BOIL THE VAT AT THE COILS', line: ['Cinder', 'All three colours! Now boil it: hit the coils.'], how: 'Hit the COIL BUMPERS, top right, 4 times: each hit heats the vat' },
      { need: 'reactor', count: 1, label: 'POUR', hint: 'THE POTION IS READY · POUR IT INTO THE REACTOR', line: ['Cinder', 'It bubbles! Pour it into the reactor.'], how: 'Now pour it: shoot the REACTOR scoop in the centre' },
    ],
    beat: "Isadora's diary is in invisible ink.",
    start: ['Cinder', 'Her ink is invisible. Brew the Potion of Seeing: the crystals!'],
    win: ['Isadora', 'The ink shows what I hid. Look to the reactor.'],
    page: 'The Still is not cold, it is quiet. It eats noise and movement, so keep the machines running and it cannot spread.',
  },
  {
    n: 7, id: 'dark', title: 'LIGHTS OUT', goal: "CINDER'S FLAME · THE LANTERNS · THE STILL'S SHADOW", reward: 400000, lastTime: 100, dark: true, flame: true, actSave: 20,
    steps: [
      { need: 'flame', count: 2, label: 'LIT SHOTS', how: "In the dark, Cinder's flame lights one shot at a time: the RAMP, an ORBIT, the REACTOR, the VAULT or the CRYSTALS. Hit the lit one, twice over (after 10 s he lights another)" },
      { need: 'tour', shots: ['orbitL', 'orbitR', 'lift'], count: 3, label: 'LANTERNS', hint: 'RELIGHT THE LANTERNS · BOTH ORBITS AND THE LIFT', line: ['Cinder', 'Now the lanterns, one by one!'], how: 'Each lantern is lit again by the shot beside it: the LEFT ORBIT, the RIGHT ORBIT and the LIFT' },
      { need: 'shadow', count: 1, label: 'SHADOW', hint: "THE STILL'S SHADOW · DRIVE IT OFF", line: ['The Still', 'I am still here.'], how: "The Still's shadow sits over one shot (it moves after 12 s): hit that shot" },
    ],
    beat: 'The Still steals the light.',
    start: ['The Still', 'Let it all… stop.'],
    win: ['Cinder', 'The lanterns are ours again.'],
    page: 'The lanterns went out first, then the clocks. I hid the last page in the reactor, where the Still cannot reach.',
  },
  {
    n: 8, id: 'reactor', title: 'REACTOR RESTART', goal: 'CHARGE · LOCK · 3 JACKPOTS · THE VAULT', reward: 500000, lastTime: 90, overloadTime: 20,
    steps: [
      { need: 'charged', count: 1, label: 'CHARGE', how: 'Charge the reactor: the RAMP, the ORBITS and the COILS fill it until its Containment opens' },
      { need: 'lock', count: 1, label: 'LOCK', hint: 'CONTAINMENT OPEN · LOCK THE REACTOR', line: ['Cinder', 'It is charged! Lock the reactor!'], how: 'Shoot the REACTOR scoop in the centre to start multiball' },
      { need: 'jackpot', count: 3, label: 'JACKPOTS', hint: 'THE REACTOR ROARS · 3 JACKPOTS', mid: ['Cinder', 'Again! It is drinking the lightning!'], how: 'Multiball! Shoot the REACTOR scoop in the centre: each one is a jackpot' },
      { need: 'vault', count: 1, label: 'HEART', hint: 'ITS HEART BEATS · CARRY THE SPARK TO THE VAULT', line: ['Cinder', 'One more: carry its spark to the Vault!'], how: 'Shoot the GRIMOIRE VAULT' },
    ],
    beat: "The reactor's heart is cold.",
    start: ['Cinder', 'Charge the reactor, then let it roar!'],
    win: ['Cinder', 'Its heart beats. So does mine.'],
    page: 'With all eight pages you can open the grimoire from the inside. Strike the storm\'s heart, then the Vault. And tell Cinder he was a good guard.',
  },
];

export const FINALE = {
  n: 9, id: 'storm', title: 'THE STILLSTORM', goal: '6 COILS · 3 STRIKES · THE VAULT', reward: 5000000, time: 260, finale: true, balls: 2,
  steps: [{ need: 'bumper', count: 6, label: 'COILS', how: 'Hit the 3 COIL BUMPERS, top right, to charge the storm' }, { need: 'heart', count: 3, label: 'HEART', hint: "THE STORM'S HEART · STRIKE IT THREE TIMES", mid: ['Isadora', 'It is weakening, Conjurer. One more!'], how: "The storm's heart hovers over one shot and hops to another every 8 s: hit the shot it hovers over" }, { need: 'vault', count: 1, label: 'FINAL BLOW', hint: 'THE STORM REELS · FINAL BLOW AT THE VAULT', how: 'Final blow: shoot the GRIMOIRE VAULT on the left' }],
  beat: 'The Still gathers into a storm over the back wall.',
  start: ['The Still', 'Every clock stops in the end.'],
  win: ['Isadora', 'You found every page. Thank you, Conjurer.'],
};

// Lights Out: the six shots Cinder's flame can light; Potion of Seeing: the three crystal colours
export const FLAME_SHOTS = ['ramp', 'orbitL', 'orbitR', 'reactor', 'vault', 'crystals'];
export const FLAME_HOP = 10;   // a lit shot not made in this long: Cinder lights another
export const SHADOW_HOP = 12;   // Lights Out: the Still's shadow moves to another shot
export const HEAD_SPINS = 10, HEAD_MAX = 5;   // the Derby: spins for a step's head start, and the most
export const POTION_COLOURS = [{ name: 'RUBY', hex: 0xff3048 }, { name: 'EMERALD', hex: 0x2cff78 }, { name: 'SAPPHIRE', hex: 0x3c9cff }];
// the finale: the shots the storm's heart hops between; Cinder's wing ball save
export const HEART_SHOTS = ['ramp', 'orbitL', 'orbitR', 'reactor', 'crystals'];
export const HEART_HOP = 8;
export const WING_LINE = ['Cinder', 'Got you!'];
export const DERBY_PAY = { 2: 100000, 3: 50000 };
export const DERBY_LOSE_LINE = ['Cinder', 'So close! The horses will race again.'];
export const LOSE_LINE = ['Cinder', 'The page fades. We will try again.'];
export const FIRST_LINE = ['Narrator', 'The workshop is silent. Somewhere in the dark, a key waits to be turned.'];
export const DONE_LINE = ['Narrator', 'The clocks run again. A new Conjurer has come.'];
// the names of the lanes a tour step asks for (shown as each one is found)
export const SHOT_NAMES = { orbitL: 'LEFT ORBIT', orbitR: 'RIGHT ORBIT', ramp: 'ALEMBIC RAMP', reactor: 'REACTOR', crystals: 'CRYSTALS', lift: 'ANNEX LIFT' };
// chapter II: the lantern each shot lights (world.lanternGroups: left, right low, right high)
export const LANTERN_OF = { orbitL: 0, orbitR: 1, lift: 2 };
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

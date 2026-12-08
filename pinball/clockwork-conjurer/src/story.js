// The story of THE CLOCKWORK CONJURER (Stage B doc, approved 2026-12-07): eight chapters and
// a finale. Each chapter is a timed minigame started at the Grimoire Vault; winning it returns
// one page of Isadora Gearhart's diary. A chapter is a list of steps, each a shot to make
// `count` times (`need` names the shot, as rules.js counts it). Times and counts are first
// guesses for the bot balance pass (Stage C step 5).
//
// Stand-ins until their own step of Stage C (marked `standIn`):
//   4 Midway Derby: the real Derby video mode comes in step 2 (until then: the L-A-B lanes).
//   5 Ink Trial: the runes in the order shown (step 3; until then: any order).
//   6 Potion: the crystals in the vat's colour order (step 3; until then: any order).
//   7 Lights Out: Cinder's flame lighting one shot at a time (step 3; until then: any 4 shots).
//   F Stillstorm: the heart hopping between shots every 4 s (step 4; until then: any 6 shots).

export const CHAPTERS = [
  {
    n: 1, id: 'wind', title: 'WIND THE DRAGON', goal: 'SPIN THE ASTROLABE ×60', reward: 100000, time: 45,
    steps: [{ need: 'spin', count: 60, label: 'SPINS', how: 'Shoot the LEFT ORBIT: every turn of the spinner at its mouth counts' }],
    beat: 'Cinder has wound down mid-breath.',
    start: ['Narrator', 'Wind the dragon. Spin the astrolabe!'],
    win: ['Cinder', 'Ahh, warm gears. You write like Isadora, apprentice.'],
    page: 'I built Cinder to guard the lab while I work. He snores steam, and he will wake for anyone who carries my letter.',
  },
  {
    n: 2, id: 'fire', title: 'FIRE IN THE ALEMBIC', goal: 'THE ALEMBIC RAMP ×3', reward: 150000, time: 45,
    steps: [{ need: 'ramp', count: 3, label: 'RAMPS', how: 'Shoot the glass ALEMBIC RAMP, just right of centre' }],
    beat: 'The furnace is cold.',
    start: ['Cinder', 'The alembic is cold. Carry the fire up the ramp!'],
    win: ['Cinder', 'Fire at last. Her furnace remembers you.'],
    page: 'The alembic must burn hot enough to melt a single second. Fire alone will not hold it; I need the orbits to count the time.',
  },
  {
    n: 3, id: 'frost', title: 'THE FROZEN ORBITS', goal: 'ORBITS ×3 · LEFT THEN RIGHT COUNTS DOUBLE', reward: 200000, time: 45,
    steps: [{ need: 'orbit', count: 3, label: 'ORBITS', how: 'Shoot the LEFT or RIGHT ORBIT (the outer loops). Left, then right within 4 s, counts 2' }],
    beat: 'Frost of stopped time holds the orrery.',
    start: ['Cinder', 'The orbits are frozen. Send the ball around!'],
    win: ['Cinder', 'The stars turn again.'],
    page: "The orrery keeps this workshop's time. Stop the orrery and the clock stops too, but only inside these walls. I think.",
  },
  {
    n: 4, id: 'derby', title: 'THE MIDWAY DERBY', goal: 'RIDE THE L-A-B LANES ×3', reward: 250000, time: 45, standIn: 'the Derby video mode arrives in the next step',
    steps: [{ need: 'lane', count: 3, label: 'LANES', how: 'Roll through the L-A-B LANES at the top (send the ball round an orbit)' }],
    beat: "Isadora's wind-up funfair horses are frozen mid-race.",
    start: ['Cinder', 'The funfair horses froze mid-race. Ride them home, apprentice!'],
    win: ['Cinder', 'First past the post! The rosette holds a page.'],
    page: 'I took the wind-up horses to the fair today. The crowd cheered so loudly that the Stopclock jumped in its jar. It wants to run. That should have warned me.',
  },
  {
    n: 5, id: 'ink', title: 'THE INK TRIAL', goal: 'UP THE LIFT · 3 ANNEX RUNES', reward: 300000, time: 45, standIn: 'rune order comes in step 3',
    steps: [{ need: 'rune', count: 3, label: 'RUNES', how: 'Ride the lit LIFT to the Annex (toss the ball up-left with the small right flipper), then hit the RUNE targets up there' }],
    beat: "The grimoire's runes are smudged.",
    start: ['Cinder', 'Up the lift to the Annex. Rewrite her runes, in order!'],
    win: ['Isadora', 'If you are reading this, apprentice, the Stopclock was my mistake.'],
    page: "I wrote the spell's runes in my own ink, in the wrong order. Whoever finds this: the order matters more than the words.",
  },
  {
    n: 6, id: 'potion', title: 'POTION OF SEEING', goal: '3 CRYSTALS, THEN THE RAMP TO POUR', reward: 350000, time: 45, standIn: 'the colour recipe comes in step 3',
    steps: [{ need: 'crystal', count: 3, label: 'CRYSTALS', how: 'Hit the CRYSTAL targets in the top-left pocket' }, { need: 'ramp', count: 1, label: 'POUR', hint: 'THE RECIPE IS READY · SHOOT THE RAMP', how: 'Now pour it: shoot the ALEMBIC RAMP, just right of centre' }],
    beat: "Isadora's diary is in invisible ink.",
    start: ['Cinder', 'The vat will tell you the recipe. Follow it exactly.'],
    win: ['Isadora', 'The ink shows what I hid. Look to the reactor.'],
    page: 'The Still is not cold, it is quiet. It eats noise and movement, so keep the machines running and it cannot spread.',
  },
  {
    n: 7, id: 'dark', title: 'LIGHTS OUT', goal: 'HIT 4 SHOTS IN THE DARK', reward: 400000, time: 45, dark: true, standIn: "Cinder's flame comes in step 3",
    steps: [{ need: 'major', count: 4, label: 'SHOTS', how: 'In the dark, make any big shot: the RAMP, an ORBIT, the REACTOR or the VAULT' }],
    beat: 'The Still steals the light.',
    start: ['The Still', 'Let it all… stop.'],
    win: ['Cinder', 'The lanterns are ours again.'],
    page: 'The lanterns went out first, then the clocks. I hid the last page in the reactor, where the Still cannot reach.',
  },
  {
    n: 8, id: 'reactor', title: 'REACTOR RESTART', goal: '3 LOCKS FOR OVERLOAD, THEN 3 JACKPOTS', reward: 500000, time: 60, overloadTime: 20,
    steps: [{ need: 'lock', count: 3, label: 'LOCKS', how: 'Shoot the REACTOR scoop in the centre 3 times to start multiball' }, { need: 'jackpot', count: 3, label: 'JACKPOTS', hint: 'THE REACTOR ROARS · 3 JACKPOTS', how: 'Multiball! Shoot the REACTOR scoop in the centre: each one is a jackpot' }],
    beat: "The reactor's heart is cold.",
    start: ['Cinder', 'Three locks, then let the reactor roar!'],
    win: ['Cinder', 'Its heart beats. So does mine.'],
    page: 'With all eight pages you can open the grimoire from the inside. Strike the storm\'s heart, then the Vault. And tell Cinder he was a good guard.',
  },
];

export const FINALE = {
  n: 9, id: 'storm', title: 'THE STILLSTORM', goal: '10 COILS · 6 STRIKES · THE VAULT', reward: 5000000, time: 90, finale: true, balls: 2,
  standIn: 'the hopping heart comes in step 4',
  steps: [{ need: 'bumper', count: 10, label: 'COILS', how: 'Hit the 3 COIL BUMPERS, top right, to charge the storm' }, { need: 'major', count: 6, label: 'HEART', hint: 'THE HEART OF THE STORM · STRIKE IT 6 TIMES', how: 'Strike the storm with big shots: the RAMP, an ORBIT, the REACTOR or the VAULT' }, { need: 'vault', count: 1, label: 'FINAL BLOW', hint: 'THE STORM REELS · FINAL BLOW AT THE VAULT', how: 'Final blow: shoot the GRIMOIRE VAULT on the left' }],
  beat: 'The Still gathers into a storm over the back wall.',
  start: ['The Still', 'Every clock stops in the end.'],
  win: ['Isadora', 'You found every page. Thank you, Conjurer.'],
};

export const LOSE_LINE = ['Cinder', 'The page fades. We will try again.'];
export const FIRST_LINE = ['Narrator', 'The workshop is silent. Somewhere in the dark, a key waits to be turned.'];
export const DONE_LINE = ['Narrator', 'The clocks run again. A new Conjurer has come.'];
// What the GOAL box says before a chapter starts
export const LIGHT_HOW = 'Light the Vault: hit the 3 CRYSTALS (top-left pocket) or knock down the 3 GEAR targets (left side)';
export const VAULT_HOW = 'The Vault is lit: shoot the GRIMOIRE VAULT, the scoop on the left behind the gear targets';
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

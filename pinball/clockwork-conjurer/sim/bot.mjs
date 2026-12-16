// Bot sim: plays full games with randomised flipper timing and reports drains,
// shot rates, stuck spots and annex traps. Usage: node sim/bot.mjs [games] [seed]
import { Table, DT } from '../src/physics.js';
import { Game } from '../src/rules.js';
import { readFileSync } from 'node:fs';

export { mulberry32, Bot } from '../src/bot.js';
import { mulberry32, Bot } from '../src/bot.js';

// The balance pass's "average player" (Stage C step 5): flips like the bot, but when the game
// wants a shot it catches about half the falling balls, lets them settle and aims with the shot
// map (sim/shotmap.json: what each point of each main flipper hits from a cradle) and some error.
export const AVERAGE = { miss: 0.08, cradle: 0.5, aimErr: 0.06 };
let SHOTMAP = null;
function shotMap() { return (SHOTMAP ??= JSON.parse(readFileSync(new URL('./shotmap.json', import.meta.url), 'utf8'))); }
// the shots the player goes for, from the game state (the same as the table's glowing circles)
export function wanted(g, t) {
  // an open Containment (or multiball's jackpots) pulses: the player goes for it too
  const lock = g.lockLit || g.multiball ? ['reactor'] : [];
  const m = g.mission;
  if (m) {
    if (m.need === 'flame') return [m.lit];
    if (m.need === 'heart') return [m.heart];
    if (m.need === 'rune') return t.balls.some((b) => b.mode === 'deck') ? [] : ['lift'];
    if (m.need === 'shadow') return m.shadow ? [m.shadow === 'orbitL' ? 'spin' : m.shadow] : [];
    if (m.need === 'derby') return [];
    if (m.need === 'tour') { const left = m.shots.filter((s) => !m.done.includes(s)); return [...lock, ...(m.order ? left.slice(0, 1) : left).map((s) => (s === 'orbitL' ? 'spin' : s))]; }
    return [...lock, ...({ spin: ['spin'], ramp: ['ramp'], orbit: ['orbitL', 'orbitR', 'spin'], lane: ['lanes'], crystal: ['crystals'], major: ['ramp', 'orbitL', 'orbitR', 'reactor', 'vault'],
      lock: ['reactor'], jackpot: ['reactor'], bumper: ['bumper'], vault: ['vault'], reactor: ['reactor'], drop: ['drops'], charged: ['ramp', 'orbitL', 'orbitR', 'bumper'] }[m.need] ?? [])];
  }
  return [...lock, ...(g.spellLit ? ['vault'] : ['crystals', 'drops'])];
}
// (the map logs only the first thing a shot hits: a left orbit crosses the spinner first, and the
// Vault is reached through its bank of drop targets)
const ALIAS = { orbitL: ['spin'], vault: ['vault', 'drops'] };
export function aimFor(fid, want) {
  const M = shotMap(); let best = null, bv = 0;
  const shots = [...new Set(want.flatMap((s) => ALIAS[s] ?? [s]))];
  for (let k = 0; k < 20; k++) {
    let v = 0;
    for (const dk of [-1, 0, 1]) { const c = M[fid + (k + dk)]; if (c) for (const s of shots) v += ((c[s] ?? 0) / c.n) * (dk ? 0.25 : 0.5); }
    if (v > bv) { bv = v; best = (k + 0.5) / 20; }
  }
  return best;
}

export function runGame(seed, opts = {}) {
  const rng = mulberry32(seed);
  const t = new Table({ rng });
  const g = new Game(t, { rng, clock: opts.clock });
  const bot = new Bot(t, rng, opts.skill ?? (opts.average ? AVERAGE : undefined));
  if (opts.average) { bot.want = () => wanted(g, t); bot.aimFor = aimFor; }
  const ballTimes = [], stuck = [], deckVisits = [];
  let launchT = null;
  t.on((e) => {
    if (e.type === 'launch' && launchT == null) launchT = e.t;
    if (e.type === 'drain' && !g.liveBalls()) { if (launchT != null) ballTimes.push(e.t - launchT); launchT = null; }
    if (e.type === 'deckEnter') deckVisits.push({ start: e.t });
    if (e.type === 'deckDrain' && deckVisits.length) deckVisits[deckVisits.length - 1].len = e.t - deckVisits[deckVisits.length - 1].start;
  });
  // the Midway Derby video mode (chapter 4) is not simulated: a place is drawn (1st about half the time)
  let derbyDue = false;
  g.onUi((u) => { if (u.type === 'stuck') stuck.push([Math.round(u.x), Math.round(u.y), u.world]); if (u.type === 'derbyStart') derbyDue = u.head ?? 0; });
  g.start(opts.story);
  const maxT = opts.maxT ?? 1200;
  while (!g.over && t.time < maxT) {
    for (let i = 0; i < 24; i++) { bot.tick(DT); t.step(); }
    g.update(24 * DT);
    if (derbyDue !== false) { const head = derbyDue; derbyDue = false; const r = rng(); g.derbyResult(r < (opts.derbyWin ?? 0.5) + 0.06 * head ? 1 : r < 0.7 ? 2 : r < 0.82 ? 3 : 4 + Math.floor(rng() * 3)); }
  }
  return { score: g.score, time: t.time, stats: g.stats, ballTimes, stuck, deckVisits, timedOut: !g.over, chapter: g.chapter, pages: g.pages.slice() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const N = Number(process.argv[2] ?? 40), seed0 = Number(process.argv[3] ?? 1);
  const agg = {}; const bt = []; const stuckAll = []; let scores = 0, timeouts = 0; const deck = [];
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const r = runGame(seed0 + i);
    scores += r.score; if (r.timedOut) timeouts++;
    for (const [k, v] of Object.entries(r.stats)) agg[k] = (agg[k] ?? 0) + v;
    bt.push(...r.ballTimes); stuckAll.push(...r.stuck); deck.push(...r.deckVisits);
  }
  const balls = agg.ballEnd ?? 1;
  const drains = ['center', 'outlaneL', 'outlaneR', 'escape'].map((w) => [w, agg['drain_' + w] ?? 0]);
  const dTot = drains.reduce((s, [, v]) => s + v, 0) || 1;
  const per = (k) => ((agg[k] ?? 0) / balls).toFixed(2);
  bt.sort((a, b) => a - b);
  console.log(`games ${N}  balls ${balls}  wall ${((Date.now() - t0) / 1000).toFixed(1)}s  timeouts ${timeouts}`);
  console.log(`avg score ${Math.round(scores / N).toLocaleString()}  avg ball ${(bt.reduce((s, v) => s + v, 0) / (bt.length || 1)).toFixed(1)}s  median ${(bt[bt.length >> 1] ?? 0).toFixed(1)}s  early(<10s) ${bt.filter((v) => v < 10).length}`);
  console.log('drains: ' + drains.map(([w, v]) => `${w} ${v} (${((100 * v) / dTot).toFixed(0)}%)`).join('  ') + `  saved ${agg.saved ?? 0}`);
  console.log(`per ball: ramp ${per('ramp')}/${per('rampTry')} tries  orbitL ${per('orbitUpL')}  orbitR ${per('orbitUpR')}  fullLoop ${per('fullLoop')}  vault ${per('vault')}  lock ${per('lock')}  multiball ${per('multiball')}  missions ${per('missionStart')}/${per('missionsDone')} done`);
  console.log(`per ball: bumper ${per('bumper')}  sling ${per('sling')}  spins ${per('spins')}  crystal ${per('crystal')}  drop ${per('drop')}  lane ${per('lane')}  skill ${per('skill')}  kickback ${per('kickback')}`);
  const dl = deck.filter((d) => d.len != null).map((d) => d.len);
  console.log(`annex: lifts ${agg.lift ?? 0} (${per('lift')}/ball)  avg time on deck ${(dl.reduce((s, v) => s + v, 0) / (dl.length || 1)).toFixed(1)}s  max ${Math.max(0, ...dl).toFixed(1)}s  traps(>40s) ${dl.filter((v) => v > 40).length}  runes ${agg.rune ?? 0}  enchant ${agg.enchant ?? 0}  inkwell ${agg.inkwell ?? 0}  quillLoop ${agg.deckLoop ?? 0}`);
  const cells = {};
  for (const [x, y, w] of stuckAll) { const k = `${w}:${Math.round(x / 20) * 20},${Math.round(y / 20) * 20}`; cells[k] = (cells[k] ?? 0) + 1; }
  console.log(`stuck events ${stuckAll.length}: ` + Object.entries(cells).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}×${v}`).join('  '));
}

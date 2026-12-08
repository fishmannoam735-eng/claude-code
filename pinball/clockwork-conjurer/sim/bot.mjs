// Bot sim: plays full games with randomised flipper timing and reports drains,
// shot rates, stuck spots and annex traps. Usage: node sim/bot.mjs [games] [seed]
import { Table, DT } from '../src/physics.js';
import { Game } from '../src/rules.js';

export { mulberry32, Bot } from '../src/bot.js';
import { mulberry32, Bot } from '../src/bot.js';

export function runGame(seed, opts = {}) {
  const rng = mulberry32(seed);
  const t = new Table({ rng });
  const g = new Game(t, { rng });
  const bot = new Bot(t, rng, opts.skill);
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
  g.onUi((u) => { if (u.type === 'stuck') stuck.push([Math.round(u.x), Math.round(u.y), u.world]); if (u.type === 'derbyStart') derbyDue = true; });
  g.start(opts.story);
  const maxT = opts.maxT ?? 1200;
  while (!g.over && t.time < maxT) {
    for (let i = 0; i < 24; i++) { bot.tick(DT); t.step(); }
    g.update(24 * DT);
    if (derbyDue) { derbyDue = false; const r = rng(); g.derbyResult(r < (opts.derbyWin ?? 0.5) ? 1 : r < 0.7 ? 2 : r < 0.82 ? 3 : 4 + Math.floor(rng() * 3)); }
  }
  return { score: g.score, time: t.time, stats: g.stats, ballTimes, stuck, deckVisits, timedOut: !g.over };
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

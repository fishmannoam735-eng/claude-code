// Bot sim: plays full games with randomised flipper timing and reports drains,
// shot rates, stuck spots and annex traps. Usage: node sim/bot.mjs [games] [seed]
import { Table, DT } from '../src/physics.js';
import { Game } from '../src/rules.js';
import * as L from '../src/layout.js';

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Bot {
  constructor(t, rng, skill = {}) {
    this.t = t; this.rng = rng;
    this.miss = skill.miss ?? 0.06;
    this.gauntletUse = skill.gauntlet ?? 0.7;
    this.press = { left: 0, right: 0 };   // seconds left holding
    this.plan = new Map();                // ball id+flipper -> scheduled flip time
    this.shooterWait = 0;
  }
  rel(f, b) {
    const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
    const px = b.x - f.x, py = b.y - f.y;
    const t = (px * ca + py * sa) / f.len;
    // signed distance above the bat (left normal for left-side bats, mirrored for right)
    const nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
    return { t, d: px * nx + py * ny };
  }
  tick(dt) {
    const t = this.t;
    for (const side of ['left', 'right']) {
      if (this.press[side] > 0) { this.press[side] -= dt; if (this.press[side] <= 0) t.setFlip(side, false); }
    }
    for (const b of t.balls) {
      if (b.mode !== 'play' && b.mode !== 'deck') continue;
      const list = b.mode === 'play' ? t.main.flippers : t.deck.flippers;
      for (const f of list) {
        const key = b.id + f.id;
        const { t: tt, d } = this.rel(f, b);
        const near = tt > -0.2 && tt < 1.1 && d > -8 && d < 90 && b.vy < 120;
        if (!near) { this.plan.delete(key); continue; }
        // one decision per approach: skip it (miss / gauntlet unused) or aim at a point on the bat
        if (!this.plan.has(key)) {
          const use = f.gauntlet ? this.rng() < this.gauntletUse : this.rng() > this.miss;
          this.plan.set(key, use ? { aim: 0.25 + this.rng() * 0.7, lead: this.rng() * 0.05 } : null);
        }
        const p = this.plan.get(key);
        if (!p || this.press[f.side] > 0) continue;
        const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
        const nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
        const vd = b.vx * nx + b.vy * ny;                 // speed toward the bat (negative = approaching)
        const gap = d - L.BALL_R - f.r0;
        const ttc = vd < -60 ? gap / -vd : Infinity;      // time to contact for a falling ball
        const rolling = gap < 6;
        if ((rolling && tt >= p.aim) || ttc < p.lead + 0.012) {
          t.setFlip(f.side, true);
          this.press[f.side] = 0.2 + this.rng() * 0.1;
          this.plan.set(key, null);
        }
      }
    }
    if (t.balls.some((b) => b.mode === 'shooter')) {
      this.shooterWait += dt;
      if (this.shooterWait > 0.4) { t.pull(0.72 + this.rng() * 0.28); t.release(); this.shooterWait = 0; }
    } else this.shooterWait = 0;
  }
}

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
  g.onUi((u) => { if (u.type === 'stuck') stuck.push([Math.round(u.x), Math.round(u.y), u.world]); });
  g.start();
  const maxT = opts.maxT ?? 1200;
  while (!g.over && t.time < maxT) {
    for (let i = 0; i < 24; i++) { bot.tick(DT); t.step(); }
    g.update(24 * DT);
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

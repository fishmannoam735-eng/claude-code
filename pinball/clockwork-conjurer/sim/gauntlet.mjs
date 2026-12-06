// Gauntlet side-flipper sweep: feed balls down the right orbit onto the gauntlet, flip at
// random times, and report the exit-angle histogram and how many reach the annex lift.
// Usage: node sim/gauntlet.mjs [x y rest up len] ...
import * as L from '../src/layout.js';
import { Table, DT } from '../src/physics.js';
import { mulberry32 } from './bot.mjs';

export function sweep(cfg, n = 600, seed = 7) {
  const G = L.FLIPPERS.find((f) => f.gauntlet);
  const saved = { ...G };
  Object.assign(G, cfg);
  const rng = mulberry32(seed);
  const hist = {}, out = {};
  let lifts = 0, flipped = 0;
  for (let i = 0; i < n; i++) {
    const t = new Table({ rng });
    t.liftLit = true;
    const b = t.addBall({ mode: 'play' });
    const fromOrbit = rng() < 0.7;
    b.x = fromOrbit ? 470 + rng() * 8 : 430 + rng() * 50; b.y = fromOrbit ? 680 : 600; b.vx = fromOrbit ? 0 : (rng() - 0.5) * 200; b.vy = fromOrbit ? -(200 + rng() * 600) : -rng() * 200;
    const flipAt = 0.05 + rng() * 0.6;
    let exitSeen = false, contactT = -1, res = 'none';
    const evs = new Set();
    t.on((e) => {
      if (e.type === 'flipperHit' && e.id === 'G') contactT = t.time;
      evs.add(e.type === 'sensor' ? e.id : e.type);
    });
    for (let k = 0; k < 2.6 / DT; k++) {
      const tt = k * DT;
      t.setFlip('right', tt >= flipAt && tt < flipAt + 0.25);
      t.step();
      if (!exitSeen && contactT > 0 && t.time - contactT > 0.03 && tt > flipAt) {
        exitSeen = true; flipped++;
        const a = Math.round((Math.atan2(b.vy, b.vx) * 180) / Math.PI / 10) * 10;
        hist[a] = (hist[a] ?? 0) + 1;
      }
      if (b.mode === 'lift') { res = 'LIFT'; lifts++; break; }
      if (b.mode === 'gone') { res = 'drain'; break; }
    }
    if (res === 'none') res = evs.has('orbitUpL') ? 'orbitL' : evs.has('saucer') ? 'saucer' : evs.has('rampEnter') ? 'ramp' : evs.has('bumper') ? 'bumper' : evs.has('standup') ? 'crystal' : evs.has('drop') ? 'drop' : 'other';
    out[res] = (out[res] ?? 0) + 1;
  }
  Object.assign(G, saved);
  return { hist, out, lifts, n, flipped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2).map(Number);
  const cfgs = [];
  for (let i = 0; i + 4 < a.length; i += 5) cfgs.push({ x: a[i], y: a[i + 1], rest: a[i + 2], up: a[i + 3], len: a[i + 4] });
  if (!cfgs.length) cfgs.push({});
  for (const c of cfgs) {
    const r = sweep(c);
    const h = Object.entries(r.hist).sort((p, q) => +p[0] - +q[0]).map(([k, v]) => `${k}:${v}`).join(' ');
    console.log(JSON.stringify(c), `lift ${((100 * r.lifts) / r.n).toFixed(1)}%`, JSON.stringify(r.out));
    console.log('   exit angles', h);
  }
}

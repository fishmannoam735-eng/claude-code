// Gauntlet cradle sweep: the ball comes down the right orbit onto the raised gauntlet,
// settles in the cradle, then the player drops the bat and re-flips after a delay.
// Usage: node sim/gcradle.mjs [x y rest up len] ...
import * as L from '../src/layout.js';
import { Table, DT } from '../src/physics.js';
import { mulberry32 } from './bot.mjs';
export function cradle(cfg, n = 400, seed = 11) {
  const G = L.FLIPPERS.find((f) => f.gauntlet); const saved = { ...G }; Object.assign(G, cfg);
  const rng = mulberry32(seed); const out = {}; let lifts = 0, cradled = 0; const byDelay = {};
  for (let i = 0; i < n; i++) {
    const t = new Table({ rng }); t.liftLit = true;
    const b = t.addBall({ mode: 'play' });
    b.x = 470 + rng() * 8; b.y = 700; b.vx = 0; b.vy = -(200 + rng() * 500);
    let phase = 'catch', tRel = 0; const delay = rng() * 0.45; let res = null;
    const evs = new Set(); t.on((e) => evs.add(e.type === 'sensor' ? e.id : e.type));
    for (let k = 0; k < 4 / DT; k++) {
      if (phase === 'catch') { t.setFlip('right', true); if (k * DT > 0.4 && Math.hypot(b.vx, b.vy) < 30) { phase = 'drop'; tRel = t.time; cradled++; } if (k * DT > 1.6) { phase = 'drop'; tRel = t.time; } }
      else if (phase === 'drop') { t.setFlip('right', false); if (t.time - tRel > delay) { phase = 'flip'; tRel = t.time; } }
      else if (phase === 'flip') { t.setFlip('right', t.time - tRel < 0.25); }
      t.step();
      if (b.mode === 'lift') { res = 'LIFT'; lifts++; const d = Math.round(delay * 20) / 20; byDelay[d] = (byDelay[d] ?? 0) + 1; break; }
      if (b.mode === 'gone') { res = 'drain'; break; }
      if (b.mode === 'held' || b.mode === 'rail') break;
    }
    res ??= evs.has('saucer') ? 'saucer' : evs.has('rampEnter') ? 'ramp' : evs.has('bumper') ? 'bumper' : evs.has('standup') ? 'crystal' : evs.has('orbitUpL') ? 'orbitL' : evs.has('drop') ? 'drop' : 'other';
    out[res] = (out[res] ?? 0) + 1;
  }
  Object.assign(G, saved);
  return { out, lifts, n, cradled, byDelay };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2).map(Number); const cfgs = [];
  for (let i = 0; i + 4 < a.length; i += 5) cfgs.push({ x: a[i], y: a[i + 1], rest: a[i + 2], up: a[i + 3], len: a[i + 4] });
  if (!cfgs.length) cfgs.push({});
  for (const c of cfgs) { const r = cradle(c); console.log(JSON.stringify(c), `cradled ${r.cradled}/${r.n}  lift ${(100 * r.lifts / r.n).toFixed(1)}%`, JSON.stringify(r.out), 'lift by delay', JSON.stringify(r.byDelay)); }
}

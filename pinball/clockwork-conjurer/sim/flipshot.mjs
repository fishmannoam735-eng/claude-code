// Flipper feel: stroke times and ball exit speed by contact point along the left flipper.
// Usage: node sim/flipshot.mjs
import { Table, DT } from '../src/physics.js';
import * as L from '../src/layout.js';
const D2R = Math.PI / 180;
const t0 = new Table({});
const f0 = t0.main.flippers.find((f) => f.id === 'L');
// stroke times
{
  const t = new Table({}); const f = t.main.flippers.find((q) => q.id === 'L');
  t.setFlip('left', true); let n = 0; while (f.ang !== f.up && n < 1000) { t.step(); n++; }
  const up = n * DT * 1000; t.setFlip('left', false); n = 0; while (f.ang !== f.rest && n < 1000) { t.step(); n++; }
  console.log(`stroke up ${up.toFixed(0)} ms, down ${(n * DT * 1000).toFixed(0)} ms`);
}
const out = [];
for (const frac of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
  const t = new Table({}); const f = t.main.flippers.find((q) => q.id === 'L');
  const b = t.addBall(); b.mode = 'play';
  const ang = f.rest, px = f.x + Math.cos(ang) * f.len * frac, py = f.y + Math.sin(ang) * f.len * frac;
  const rr = f.r0 + (f.r1 - f.r0) * frac + 13.6;
  b.x = px - Math.sin(ang) * rr; b.y = py + Math.cos(ang) * rr; b.vx = 0; b.vy = 0;
  t.setFlip('left', true);
  for (let i = 0; i < 0.12 / DT; i++) t.step();
  out.push(`${frac}: ${Math.hypot(b.vx, b.vy).toFixed(0)} @${(Math.atan2(b.vy, b.vx) / D2R).toFixed(0)}°`);
}
console.log('exit speed by contact point (frac of length): ' + out.join('  '));

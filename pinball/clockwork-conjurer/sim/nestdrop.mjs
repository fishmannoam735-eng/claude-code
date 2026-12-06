// Drops balls at random spots/velocities in the upper bumper nest and reports any that
// stay there (endless bumper loops). Usage: node sim/nestdrop.mjs [n] [seed]
import { Table, DT } from '../src/physics.js';
import { mulberry32 } from '../src/bot.js';
const n = +(process.argv[2] ?? 300), rng = mulberry32(+(process.argv[3] ?? 7));
const inNest = (b) => b.mode === 'play' && b.x > 270 && b.x < 445 && b.y > 640 && b.y < 960;
const t = new Table({ rng });
const trapped = [];
for (let i = 0; i < n; i++) {
  for (const b of t.balls) b.mode = 'gone';
  t.balls.length = 0;
  const b = t.addBall();
  b.mode = 'play';
  b.x = 290 + rng() * 145; b.y = 690 + rng() * 200;
  const a = rng() * Math.PI * 2, s = rng() * 900;
  b.vx = Math.cos(a) * s; b.vy = Math.sin(a) * s;
  const x0 = b.x, y0 = b.y, vx0 = b.vx, vy0 = b.vy;
  let inT = 0, pts = [];
  for (let k = 0; k < 1200 * 40; k++) {
    t.step();
    if (b.mode === 'gone') break;
    if (inNest(b)) { inT += DT; if (k % 600 === 0) pts.push([Math.round(b.x), Math.round(b.y), b.mode]); } else if (b.mode === 'play' && b.y < 600) break;
  }
  if (inT > 15) trapped.push({ x0, y0, vx0, vy0, inT, end: [b.x, b.y, b.vx, b.vy, b.mode], pts: pts.slice(-12) });
  t.events.length = 0;
}
console.log(`trapped ${trapped.length}/${n}`);
for (const tr of trapped.slice(0, 6)) console.log(JSON.stringify(tr, (k, v) => typeof v === 'number' ? Math.round(v) : v));

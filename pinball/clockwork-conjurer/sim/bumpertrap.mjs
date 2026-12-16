// Measures how long balls stay continuously in the pop-bumper nest (endless bumper loops).
// Usage: node sim/bumpertrap.mjs [games] [seed]
import { Table, DT } from '../src/physics.js';
import { Game } from '../src/rules.js';
import { mulberry32, Bot } from '../src/bot.js';

const games = +(process.argv[2] ?? 10), seed0 = +(process.argv[3] ?? 1);
const inNest = (b) => b.mode === 'play' && b.x > 280 && b.x < 445 && b.y > 670 && b.y < 900;
const stretches = [], spots = {};
let total = 0, nestT = 0;
for (let gi = 0; gi < games; gi++) {
  const rng = mulberry32(seed0 + gi);
  const t = new Table({ rng }), g = new Game(t, { rng }), bot = new Bot(t, rng);
  const st = new Map();
  g.start();
  while (!g.over && t.time < 900) {
    for (let i = 0; i < 24; i++) { bot.tick(DT); t.step(); }
    g.update(24 * DT);
    for (const b of t.balls) {
      if (inNest(b)) {
        nestT += 24 * DT;
        const s = st.get(b) ?? { t0: t.time, pts: [] }; st.set(b, s);
        if (s.pts.length < 400) s.pts.push([b.x, b.y]);
      } else if (st.has(b)) { const s = st.get(b); stretches.push({ len: t.time - s.t0, s }); st.delete(b); }
    }
    total += 24 * DT;
  }
  for (const s of st.values()) stretches.push({ len: t.time - s.t0, s, open: true });
}
stretches.sort((a, b) => b.len - a.len);
console.log(`nest share ${(nestT / total * 100).toFixed(1)}%  visits ${stretches.length}`);
console.log('longest:', stretches.slice(0, 8).map((x) => x.len.toFixed(1) + (x.open ? '*' : '')).join(' '));
const long = stretches.filter((x) => x.len > 10).length;
console.log(`visits >10 s: ${long}   >30 s: ${stretches.filter((x) => x.len > 30).length}`);
if (stretches[0]) {
  const c = {};
  for (const [x, y] of stretches[0].s.pts) { const k = `${Math.round(x / 10) * 10},${Math.round(y / 10) * 10}`; c[k] = (c[k] ?? 0) + 1; }
  console.log('longest visit cells:', Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}×${v}`).join(' '));
}

// Draw gauntlet toss traces. Usage: node sim/gtrace.mjs out.svg [x y rest up len]
import fs from 'node:fs';
import * as L from '../src/layout.js';
import { Table, DT } from '../src/physics.js';
import { drawSVG } from './draw.mjs';
import { mulberry32 } from './bot.mjs';
const a = process.argv.slice(3).map(Number);
const G = L.FLIPPERS.find((f) => f.gauntlet);
if (a.length === 5) Object.assign(G, { x: a[0], y: a[1], rest: a[2], up: a[3], len: a[4] });
const rng = mulberry32(3); const traces = [];
for (let i = 0; i < 400 && traces.length < 45; i++) {
  const t = new Table({ rng }); t.liftLit = true;
  const b = t.addBall({ mode: 'play' });
  b.x = 470 + rng() * 8; b.y = 680; b.vx = 0; b.vy = -(200 + rng() * 600);
  const flipAt = 0.05 + rng() * 0.6; let hit = false, pts = [];
  t.on((e) => { if (e.type === 'flipperHit' && e.id === 'G' && t.time > flipAt) hit = true; });
  for (let k = 0; k < 1.8 / DT; k++) {
    t.setFlip('right', k * DT >= flipAt && k * DT < flipAt + 0.25); t.step();
    if (hit && k % 10 === 0) pts.push([b.x, b.y]);
    if (b.mode !== 'play') break;
  }
  if (hit && pts.length > 3) {
    const ang = Math.atan2(pts[3][1] - pts[0][1], pts[3][0] - pts[0][0]) * 180 / Math.PI;
    if (ang > 120) traces.push({ pts, col: b.mode === 'lift' || b.mode === 'held' ? '#0f0' : `hsl(${(ang - 120) * 5} 90% 60%)` });
  }
}
fs.writeFileSync(process.argv[2], drawSVG(traces, { scale: 1.2 }));

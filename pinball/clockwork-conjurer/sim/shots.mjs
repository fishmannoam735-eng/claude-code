// Shot map: flip a ball from points along each flipper and trace where it goes.
// Usage: node sim/shots.mjs out.svg [flipperId ...]
import fs from 'node:fs';
import { Table, DT } from '../src/physics.js';
import { drawSVG } from './draw.mjs';
import * as L from '../src/layout.js';

export function shot(fid, tPos, { roll = 380, flipDelay = 0, secs = 1.6, gauntletDrop = null } = {}) {
  const t = new Table({ rng: () => 0.5 });
  t.liftLit = false;
  const all = [...t.main.flippers];
  const f = all.find((q) => q.id === fid);
  const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
  const nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
  const rad = f.r0 + (f.r1 - f.r0) * tPos;
  const b = t.addBall({ mode: 'play' });
  if (gauntletDrop) Object.assign(b, gauntletDrop);
  else {
    b.x = f.x + ca * f.len * tPos + nx * (rad + L.BALL_R + 0.5);
    b.y = f.y + sa * f.len * tPos + ny * (rad + L.BALL_R + 0.5);
    b.vx = ca * roll; b.vy = sa * roll;
  }
  const pts = [];
  const ev = [];
  t.on((e) => ev.push(e.type === 'sensor' ? e.id : e.type));
  let held = 0;
  for (let i = 0; i < secs / DT; i++) {
    if (i * DT >= flipDelay && held < 0.25) { t.setFlip(f.side, true); held += DT; } else t.setFlip(f.side, false);
    t.step();
    if (i % 12 === 0) pts.push([b.x, b.y]);
    if (b.mode !== 'play') { pts.push([b.x, b.y]); break; }
  }
  return { pts, ev, mode: b.mode, end: [b.x, b.y] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ids = process.argv.slice(3).length ? process.argv.slice(3) : ['L', 'R'];
  const traces = [];
  for (const id of ids) {
    for (let tp = 0.1; tp <= 0.96; tp += 0.06) {
      const r = shot(id, tp);
      const hue = Math.round(((tp - 0.1) / 0.86) * 280);
      traces.push({ pts: r.pts, col: `hsl(${hue} 95% 60%)` });
      console.log(id, tp.toFixed(2), r.mode.padEnd(5), r.ev.filter((e) => !['wall', 'flip', 'flipperHit', 'rubber'].includes(e)).join(',') || '-');
    }
  }
  fs.writeFileSync(process.argv[2], drawSVG(traces, { scale: 1.2 }));
}

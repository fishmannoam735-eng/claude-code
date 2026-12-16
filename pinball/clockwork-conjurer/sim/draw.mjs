// Top-down debug drawing of the layout (SVG), optionally with ball traces.
// Usage: node sim/draw.mjs out.svg [traces.json]
import fs from 'node:fs';
import * as L from '../src/layout.js';
import { Table, Path } from '../src/physics.js';

export function drawSVG(traces = [], opts = {}) {
  const t = new Table();
  const X0 = -240, Y0 = -20, W = 790, H = 1010, S = opts.scale ?? 1;
  const tx = (x) => (x - X0) * S, ty = (y) => (H - (y - Y0)) * S;
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W * S}" height="${H * S}" viewBox="0 0 ${W * S} ${H * S}" style="background:#1b1611">`);
  const b = L.DECK.bounds;
  o.push(`<rect x="${tx(b.x0)}" y="${ty(b.y1)}" width="${(b.x1 - b.x0) * S}" height="${(b.y1 - b.y0) * S}" fill="#3a2a1a" opacity=".6"/>`);
  o.push(`<rect x="${tx(0)}" y="${ty(960)}" width="${524 * S}" height="${990 * S}" fill="#cdb68f" opacity=".18"/>`);
  const line = (pts, col, w) => o.push(`<polyline fill="none" stroke="${col}" stroke-width="${w * S}" stroke-linecap="round" stroke-linejoin="round" points="${pts.map((p) => tx(p[0]) + ',' + ty(p[1])).join(' ')}"/>`);
  const circ = (x, y, r, col, fill = 'none') => o.push(`<circle cx="${tx(x)}" cy="${ty(y)}" r="${r * S}" stroke="${col}" fill="${fill}" stroke-width="${1.5 * S}"/>`);
  for (const w of [...L.WALLS]) line(w.pts, '#d8b878', w.r * 2);
  for (const w of L.DECK.walls) line(w.pts, '#7fb0ff', w.r * 2);
  for (const p of L.POSTS) circ(p.x, p.y, p.r, '#fff', '#eee');
  for (const p of L.DECK.posts) circ(p.x, p.y, p.r, '#fff', '#eee');
  circ(L.REACTOR.x, L.REACTOR.y, L.REACTOR.r, '#a09cff', '#3c3a66');
  for (const bp of [...L.BUMPERS, ...L.DECK.bumpers]) circ(bp.x, bp.y, bp.r, '#ffb040', '#7a4a18');
  for (const s of L.SLINGS) line([s.a, s.b], '#ff6060', 8);
  for (const s of [...L.STANDUPS, ...L.DECK.standups]) line([s.a, s.b], '#c070ff', 8);
  for (const d of L.DROPS) line([d.a, d.b], '#f0d040', 8);
  for (const g of L.GATES) line([g.a, g.b], '#60ff90', 5);
  for (const s of [...L.SAUCERS, ...L.DECK.saucers]) circ(s.x, s.y, s.grab, '#60d0ff');
  const fl = (f, ang, col) => {
    const a = (ang * Math.PI) / 180;
    line([[f.x, f.y], [f.x + Math.cos(a) * f.len, f.y + Math.sin(a) * f.len]], col, f.r0 * 2);
  };
  for (const f of [...L.FLIPPERS, ...L.DECK.flippers]) { fl(f, f.up, 'rgba(120,255,120,.35)'); fl(f, f.rest, '#e0a040'); }
  const ramp = new Path(L.RAMP.pts, 12);
  line(ramp.p, 'rgba(255,140,40,.7)', 3);
  line(new Path(L.LIFT.pts, 6).p, 'rgba(60,220,90,.8)', 3);
  line(new Path(L.PIPE.pts, 6).p, 'rgba(200,110,50,.8)', 3);
  for (const s of [...L.SENSORS, ...L.DECK.sensors]) o.push(`<rect x="${tx(s.x0)}" y="${ty(s.y1)}" width="${(s.x1 - s.x0) * S}" height="${(s.y1 - s.y0) * S}" fill="none" stroke="#5ff" stroke-dasharray="3 3" stroke-width="1"/>`);
  for (const [k, z] of Object.entries(L.ZONES)) if (z.x0 !== undefined) o.push(`<rect x="${tx(z.x0)}" y="${ty(z.y1)}" width="${(z.x1 - z.x0) * S}" height="${(z.y1 - z.y0) * S}" fill="rgba(255,80,200,.15)" stroke="#f5c" stroke-width="1"/>`);
  for (let y = 0; y <= 960; y += 100) o.push(`<text x="2" y="${ty(y)}" fill="#888" font-size="${10 * S}">${y}</text>`);
  for (let x = -200; x <= 500; x += 100) o.push(`<text x="${tx(x)}" y="${H * S - 2}" fill="#888" font-size="${10 * S}">${x}</text>`);
  traces.forEach((tr, i) => {
    const col = tr.col ?? `hsl(${(i * 47) % 360} 90% 60%)`;
    line(tr.pts, col, 1.6);
    if (tr.pts.length) circ(tr.pts[0][0], tr.pts[0][1], 3, col, col);
  });
  o.push('</svg>');
  return o.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tr = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : [];
  fs.writeFileSync(process.argv[2] ?? 'layout.svg', drawSVG(tr, { scale: 1.2 }));
}

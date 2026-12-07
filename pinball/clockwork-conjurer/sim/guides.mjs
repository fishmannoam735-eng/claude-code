// Stage 3: layout guide pictures for the Gemini art prompts, drawn from the real
// layout so the paintings line up with the physics. Usage: node sim/guides.mjs outDir
// Colour key (repeated in the prompts):
//   black          outside the table (crop zone)
//   cream          open playfield to paint
//   dark brown     brass rails / walls (paint a dark ink shadow outline under them)
//   grey           a 3D toy stands here (paint only a plain round brass or stone base)
//   near-black dot a hole (saucer / scoop)
//   cyan lines     glowing rune-ink shot paths, flippers -> each shot
//   rings          feature emblems: cyan magic circle, blue reactor rings, violet nest ring
//   gold frame     empty title cartouche (lettering is added later, keep it plain)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as L from '../src/layout.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? 'guides';
fs.mkdirSync(out, { recursive: true });

const C = { void: '#000000', field: '#f3ead2', wall: '#4a2c14', toy: '#8c8c8c', hole: '#1a1a1a', path: '#12c4ff', nest: '#9a5cff', reactor: '#3f62ff', gold: '#c8962e' };

function canvasFor(x0, y0, wmm, hmm, wpx, hpx) {
  const s = wpx / wmm;
  const tx = (x) => ((x - x0) * s).toFixed(1), ty = (y) => ((y0 + hmm - y) * s).toFixed(1);
  const o = [];
  const pts = (p) => p.map(([x, y]) => tx(x) + ',' + ty(y)).join(' ');
  return {
    s, o,
    poly: (p, fill) => o.push(`<polygon points="${pts(p)}" fill="${fill}"/>`),
    line: (p, col, w, extra = '') => o.push(`<polyline fill="none" stroke="${col}" stroke-width="${(w * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" points="${pts(p)}" ${extra}/>`),
    circ: (x, y, r, fill, stroke = 'none', sw = 0) => o.push(`<circle cx="${tx(x)}" cy="${ty(y)}" r="${(r * s).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${(sw * s).toFixed(1)}"/>`),
    rect: (xa, ya, xb, yb, fill, stroke = 'none', sw = 0, rx = 0) => o.push(`<rect x="${tx(xa)}" y="${ty(yb)}" width="${((xb - xa) * s).toFixed(1)}" height="${((yb - ya) * s).toFixed(1)}" rx="${rx * s}" fill="${fill}" stroke="${stroke}" stroke-width="${(sw * s).toFixed(1)}"/>`),
    svg: (wpx2, hpx2) => `<svg xmlns="http://www.w3.org/2000/svg" width="${wpx2}" height="${hpx2}" viewBox="0 0 ${wpx2} ${hpx2}"><rect width="100%" height="100%" fill="${C.void}"/>${o.join('')}</svg>`,
  };
}
const capsule = (g, f, ang) => {
  const a = (ang * Math.PI) / 180, ex = f.x + Math.cos(a) * f.len, ey = f.y + Math.sin(a) * f.len;
  g.line([[f.x, f.y], [ex, ey]], C.toy, (f.r0 + f.r1) * 1.05);
  g.circ(f.x, f.y, f.r0, C.toy); g.circ(ex, ey, f.r1, C.toy);
};

// ---------------------------------------------------------------- main playfield (9:16)
// 1080 x 1920 px spans table y 0..964 and x centred on 262 (542.2 mm wide).
const PF = { wpx: 1080, hpx: 1920, hmm: 964 }; PF.wmm = PF.hmm * PF.wpx / PF.hpx; PF.x0 = 262 - PF.wmm / 2;
{
  const g = canvasFor(PF.x0, 0, PF.wmm, PF.hmm, PF.wpx, PF.hpx);
  const outer = L.WALLS.find((w) => w.name === 'outer').pts;
  g.poly([[0, 0], ...outer, [524, 0]], C.field);
  // feature emblems (under everything)
  g.circ(244, 330, 98, 'none', C.path, 3); g.circ(244, 330, 86, 'none', C.path, 1.5);
  for (const r of [62, 76, 90]) g.circ(L.REACTOR.x, L.REACTOR.y, r, 'none', C.reactor, 2);
  g.circ(372, 768, 84, 'none', C.nest, 3);
  g.rect(160, 184, 328, 222, 'none', C.gold, 2.5, 8);
  // shot paths from the flippers
  // rays fan out of the magic circle (drawn only outside it) to every shot
  const from = [244, 330];
  const shots = [[24, 540], [96, 600], [228, 640], [330, 596], [425, 548], [464, 560]];
  for (const [x, y] of shots) {
    const mx = (from[0] + x) / 2, my = (from[1] + y) / 2 - 40;
    const curve = []; for (let k = 0; k <= 32; k++) { const t = k / 32; const px = (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * mx + t * t * x, py = (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * my + t * t * y; if (Math.hypot(px - 244, py - 330) > 100) curve.push([px, py]); }
    g.line(curve, C.path, 4);
  }
  // 3D toys
  for (const b of L.BUMPERS) g.circ(b.x, b.y, b.r + 6, C.toy);
  g.circ(L.REACTOR.x, L.REACTOR.y, L.REACTOR.r + 4, C.toy);
  for (const s of L.SLINGS) g.poly([s.a, s.inner, s.b], C.toy);
  for (const p of L.POSTS) g.circ(p.x, p.y, p.r + 2, C.toy);
  for (const d of L.DROPS) g.line([d.a, d.b], C.toy, 10);
  for (const t of L.STANDUPS) g.line([t.a, t.b], C.toy, 9);
  for (const f of L.FLIPPERS) capsule(g, f, f.rest);
  const z = L.ZONES.liftPlate; g.rect(z.x0 + 6, z.y0 + 6, z.x1 - 6, z.y1 - 6, C.toy, 'none', 0, 6);
  g.rect(16, 552, 48, 568, C.toy);                       // astrolabe spinner
  g.circ(92, 92, 36, C.toy); g.circ(396, 92, 34, C.toy);  // potion vat, steam boiler
  g.poly([[0, 0], [524, 0], [524, 30], [488, 30], [488, 20], [330, 20], [300, 34], [188, 34], [158, 20], [0, 20]], C.toy); // apron
  for (const s of L.SAUCERS) g.circ(s.x, s.y, s.r + 3, C.hole);
  // rails last so they sit on top
  for (const w of L.WALLS) g.line(w.pts, C.wall, w.r * 2 + 3);
  for (const gt of L.GATES) g.line([gt.a, gt.b], C.wall, 4);
  fs.writeFileSync(`${out}/guide-playfield.svg`, g.svg(PF.wpx, PF.hpx));
}

// ---------------------------------------------------------------- annex deck (1:1)
const DK = { x0: -228, y0: 466, mm: 298, px: 1024 };
{
  const g = canvasFor(DK.x0, DK.y0, DK.mm, DK.mm, DK.px, DK.px);
  const outer = L.DECK.walls.find((w) => w.name === 'deckOuter').pts;
  g.poly(outer, C.field);
  g.rect(-151, 492, -9, 534, C.field);                   // flipper apron of the deck
  g.rect(0, 500, 60, 760, '#6a7f86');                     // glass floor over the main table: keep plain
  g.circ(-84, 645, 52, 'none', C.path, 2.5);             // enchantment circle around the crystal bumper
  g.line([[-80, 535], [-84, 600]], C.path, 3); g.line([[-80, 535], [-128, 720]], C.path, 3); g.line([[-80, 535], [-24, 720]], C.path, 3);
  for (const b of L.DECK.bumpers) g.circ(b.x, b.y, b.r + 5, C.toy);
  for (const t of L.DECK.standups) g.line([t.a, t.b], C.toy, 9);
  for (const p of L.DECK.posts) g.circ(p.x, p.y, p.r + 2, C.toy);
  for (const f of L.DECK.flippers) capsule(g, f, f.rest);
  for (const s of L.DECK.saucers) g.circ(s.x, s.y, s.r + 3, C.hole);
  for (const w of L.DECK.walls) g.line(w.pts, C.wall, w.r * 2 + 3);
  fs.writeFileSync(`${out}/guide-annex.svg`, g.svg(DK.px, DK.px));
}
fs.writeFileSync(`${out}/guides.json`, JSON.stringify({ playfield: PF, annex: DK }, null, 1));

// rasterise
const b = await chromium.launch();
for (const [n, w, h] of [['playfield', PF.wpx, PF.hpx], ['annex', DK.px, DK.px]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.setContent(`<body style="margin:0">${fs.readFileSync(`${out}/guide-${n}.svg`, 'utf8')}</body>`);
  await p.screenshot({ path: `${out}/guide-${n}.png` });
}
await b.close();
console.log('wrote', out);

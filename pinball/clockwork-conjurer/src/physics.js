// 1200 Hz ball physics for THE CLOCKWORK CONJURER. Pure JS, no DOM: the browser game
// and the Node bot sims both import this file.
import * as L from './layout.js';

export const HZ = 1200;
export const DT = 1 / HZ;
export let G = 850;                                          // gravity along the plane, mm/s^2
export let GV = G / Math.tan((L.TILT_DEG * Math.PI) / 180);   // vertical gravity (rails, lifts)
// The app's levels tilt the table more or less: Easy is flatter (a slower ball), Hard steeper.
export const LEVEL_GRAVITY = { easy: 0.82, normal: 1, hard: 1.15 };
export const LEVEL_CLOCK = { easy: 1.2, normal: 1, hard: 0.9 };   // chapter clocks (rules.js)
export function setLevel(level) {
  G = 850 * (LEVEL_GRAVITY[level] ?? 1);
  GV = G / Math.tan((L.TILT_DEG * Math.PI) / 180);
}
export const VMAX = 2200;
const R = L.BALL_R;
const D2R = Math.PI / 180;

// ------------------------------------------------------------------ helpers
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function catmull(pts, perSeg = 16) {
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  const out = [];
  for (let i = 1; i < P.length - 2; i++) {
    for (let k = 0; k < perSeg; k++) {
      const t = k / perSeg, t2 = t * t, t3 = t2 * t;
      const p = [0, 1, 2].map((j) => 0.5 * (2 * P[i][j] + (-P[i - 1][j] + P[i + 1][j]) * t + (2 * P[i - 1][j] - 5 * P[i][j] + 4 * P[i + 1][j] - P[i + 2][j]) * t2 + (-P[i - 1][j] + 3 * P[i][j] - 3 * P[i + 1][j] + P[i + 2][j]) * t3));
      out.push(p);
    }
  }
  out.push([...pts[pts.length - 1]]);
  return out;
}

// A sampled 3D path with arc length, used by the ramp rail, lift and pipe.
export class Path {
  constructor(pts, perSeg = 16) {
    this.p = catmull(pts.map((q) => [q[0], q[1], q[2] ?? 0]), perSeg);
    this.s = [0];
    for (let i = 1; i < this.p.length; i++) {
      const a = this.p[i - 1], b = this.p[i];
      this.s.push(this.s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    this.len = this.s[this.s.length - 1];
  }
  idx(s) {
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    return lo;
  }
  at(s) {
    s = clamp(s, 0, this.len);
    const i = Math.min(this.idx(s), this.p.length - 2);
    const a = this.p[i], b = this.p[i + 1], seg = this.s[i + 1] - this.s[i] || 1;
    const t = (s - this.s[i]) / seg;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  tangent(s) {
    s = clamp(s, 0, this.len);
    const i = Math.min(this.idx(s), this.p.length - 2);
    const a = this.p[i], b = this.p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  }
}

// ------------------------------------------------------------------ world
// A world is one flat plane of colliders (the main playfield or the annex deck).
class World {
  constructor(name) {
    this.name = name;
    this.segs = [];      // static segments
    this.circles = [];   // static circles (posts, toys)
    this.bumpers = [];
    this.slings = [];
    this.standups = [];
    this.drops = [];
    this.gates = [];
    this.flippers = [];
    this.saucers = [];
    this.sensors = [];
    this.cell = 32;
  }
  addPolyline(w) {
    const m = L.MAT[w.mat] ?? L.MAT.wall;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const [ax, ay] = w.pts[i], [bx, by] = w.pts[i + 1];
      this.segs.push({ ax, ay, bx, by, r: w.r, e: m.e, mu: m.mu, name: w.name });
    }
  }
  buildGrid() {
    this.grid = new Map();
    const put = (o, x0, y0, x1, y1) => {
      const c = this.cell;
      for (let cx = Math.floor(x0 / c); cx <= Math.floor(x1 / c); cx++)
        for (let cy = Math.floor(y0 / c); cy <= Math.floor(y1 / c); cy++) {
          const k = cx * 1000 + cy;
          let a = this.grid.get(k);
          if (!a) this.grid.set(k, (a = []));
          a.push(o);
        }
    };
    const pad = R + 6;
    for (const s of this.segs) put(s, Math.min(s.ax, s.bx) - s.r - pad, Math.min(s.ay, s.by) - s.r - pad, Math.max(s.ax, s.bx) + s.r + pad, Math.max(s.ay, s.by) + s.r + pad);
    for (const c of this.circles) put(c, c.x - c.r - pad, c.y - c.r - pad, c.x + c.r + pad, c.y + c.r + pad);
  }
  near(x, y) {
    return this.grid.get(Math.floor(x / this.cell) * 1000 + Math.floor(y / this.cell)) ?? [];
  }
}

function mkFlipper(f) {
  return { ...f, rest: f.rest * D2R, up: f.up * D2R, ang: f.rest * D2R, w: 0, pressed: false, dir: Math.sign(f.up - f.rest), dead: false };
}

// ------------------------------------------------------------------ table
export class Table {
  constructor(opts = {}) {
    this.rng = opts.rng ?? Math.random;
    this.events = [];          // drained by the game each frame
    this.listeners = [];
    this.balls = [];
    this.nextId = 1;
    this.time = 0;
    this.tilted = false;
    this.liftLit = true;
    this.kickbackLit = true;
    this.deckTime = 0;         // seconds left on the annex timer
    this.plunger = 0;          // 0..1 pull
    this.flipKeys = { left: false, right: false };

    const main = (this.main = new World('main'));
    for (const w of L.WALLS) main.addPolyline(w);
    for (const p of L.POSTS) main.circles.push({ x: p.x, y: p.y, r: p.r, e: L.MAT.rubber.e, mu: L.MAT.rubber.mu });
    main.circles.push({ x: L.REACTOR.x, y: L.REACTOR.y, r: L.REACTOR.r, e: 0.4, mu: 0.06, name: 'reactor' });
    main.bumpers = L.BUMPERS.map((b) => ({ ...b, cool: 0, hitT: -9 }));
    main.slings = L.SLINGS.map((s) => ({ ...s, cool: 0, hitT: -9 }));
    main.standups = L.STANDUPS.map((s) => ({ ...s, cool: 0, hitT: -9 }));
    main.drops = L.DROPS.map((d) => ({ ...d, up: true, downT: -9 }));
    main.gates = L.GATES.map((g) => ({ ...g, swing: 0 }));
    main.flippers = L.FLIPPERS.map(mkFlipper);
    main.saucers = L.SAUCERS.map((s) => ({ ...s }));
    main.sensors = L.SENSORS;
    main.buildGrid();

    const deck = (this.deck = new World('deck'));
    for (const w of L.DECK.walls) deck.addPolyline(w);
    for (const p of L.DECK.posts) deck.circles.push({ x: p.x, y: p.y, r: p.r, e: L.MAT.rubber.e, mu: L.MAT.rubber.mu });
    deck.bumpers = L.DECK.bumpers.map((b) => ({ ...b, cool: 0, hitT: -9 }));
    deck.standups = L.DECK.standups.map((s) => ({ ...s, cool: 0, hitT: -9 }));
    deck.flippers = L.DECK.flippers.map(mkFlipper);
    deck.saucers = L.DECK.saucers.map((s) => ({ ...s }));
    deck.sensors = L.DECK.sensors;
    deck.buildGrid();

    this.ramp = new Path(L.RAMP.pts, 18);
    this.lift = new Path(L.LIFT.pts, 10);
    this.pipe = new Path(L.PIPE.pts, 10);
    this.gauntlet = main.flippers.find((f) => f.gauntlet);
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) {
    const ev = { type, t: this.time, ...data };
    this.events.push(ev);
    for (const fn of this.listeners) fn(ev);
  }

  // -------------------------------------------------------------- balls
  addBall(where = 'shooter') {
    const b = { id: this.nextId++, x: L.SHOOTER.x, y: L.SHOOTER.y, vx: 0, vy: 0, h: 0, mode: 'shooter', inside: new Set(), still: 0, ignore: null, ignoreT: 0, hold: 0, born: this.time };
    if (where !== 'shooter') Object.assign(b, where);
    this.balls.push(b);
    return b;
  }
  live() { return this.balls.filter((b) => b.mode !== 'gone'); }

  // -------------------------------------------------------------- input
  setFlip(side, down) {
    this.flipKeys[side] = down;
  }
  pull(p) { this.plunger = clamp(p, 0, 1); }
  release() {
    const p = this.plunger;
    this.plunger = 0;
    let launched = false;
    for (const b of this.balls) if (b.mode === 'shooter') {
      b.mode = 'play';
      b.vy = L.SHOOTER.min + L.SHOOTER.perPull * p;
      b.vx = 0;
      launched = true;
    }
    if (launched) this.emit('launch', { power: p });
    return launched;
  }
  autoLaunch(power = 0.95) { this.plunger = power; return this.release(); }
  nudge(dx, dy) {
    for (const b of this.balls) if (b.mode === 'play' || b.mode === 'deck') { b.vx += dx; b.vy += dy; }
    this.emit('nudge', { dx, dy });
  }
  hold(b, seconds) { b.hold = seconds; }

  // -------------------------------------------------------------- step
  step() {
    this.time += DT;
    const deckLive = this.deckTime > 0 && !this.tilted;
    if (this.deckTime > 0) {
      this.deckTime = Math.max(0, this.deckTime - DT);
      if (this.deckTime === 0) this.emit('deckTimeout');
    }
    this.moveFlippers(this.main.flippers, !this.tilted);
    this.moveFlippers(this.deck.flippers, deckLive);
    for (const g of this.main.gates) g.swing *= 0.995;

    for (const b of this.balls) {
      if (b.ignoreT > 0) b.ignoreT -= DT;
      switch (b.mode) {
        case 'play': this.stepPlane(b, this.main, true); break;
        case 'deck': this.stepPlane(b, this.deck, deckLive); break;
        case 'rail': this.stepRail(b); break;
        case 'lift': this.stepAnim(b, this.lift, L.LIFT.time, () => this.landOnDeck(b)); break;
        case 'pipe': this.stepAnim(b, this.pipe, L.PIPE.time, () => this.exitPipe(b)); break;
        case 'held': this.stepHeld(b); break;
        case 'shooter': b.x = L.SHOOTER.x; b.y = L.SHOOTER.y - this.plunger * 30; b.vx = b.vy = 0; break;
      }
    }
    this.ballBall();
  }

  moveFlippers(list, powered) {
    for (const f of list) {
      const want = powered && !f.dead && this.flipKeys[f.side];
      f.pressed = want;
      const prev = f.ang;
      if (want) {
        f.ang += f.dir * L.FLIP.upSpeed * DT;
        if ((f.ang - f.up) * f.dir > 0) f.ang = f.up;
      } else {
        f.ang -= f.dir * L.FLIP.downSpeed * DT;
        if ((f.ang - f.rest) * f.dir < 0) f.ang = f.rest;
      }
      f.w = (f.ang - prev) / DT;
      if (want && prev !== f.ang && prev === f.rest) this.emit('flip', { id: f.id, up: true });
      if (!want && prev !== f.ang && prev === f.up) this.emit('flip', { id: f.id, up: false });
    }
  }

  // Resolve a contact with surface velocity (svx, svy). Returns impact speed.
  resolve(b, nx, ny, e, mu, svx = 0, svy = 0) {
    let rvx = b.vx - svx, rvy = b.vy - svy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return 0;
    const imp = -vn;
    const ee = imp < 40 ? 0 : e;
    rvx -= (1 + ee) * vn * nx;
    rvy -= (1 + ee) * vn * ny;
    if (imp > 60) {
      // tangential friction on impacts only (every-substep friction glues the ball)
      const vn2 = rvx * nx + rvy * ny;
      const tx = rvx - vn2 * nx, ty = rvy - vn2 * ny;
      rvx -= mu * tx; rvy -= mu * ty;
    }
    b.vx = rvx + svx; b.vy = rvy + svy;
    return imp;
  }

  segContact(b, ax, ay, bx, by, r) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    let t = ((b.x - ax) * dx + (b.y - ay) * dy) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const cx = ax + t * dx, cy = ay + t * dy;
    const ex = b.x - cx, ey = b.y - cy, rr = R + r, d2 = ex * ex + ey * ey;
    if (d2 >= rr * rr) return null;
    const d = Math.sqrt(d2) || 1e-9;
    const nx = ex / d, ny = ey / d;
    b.x = cx + nx * rr; b.y = cy + ny * rr;
    return { nx, ny, t };
  }
  circleContact(b, x, y, r) {
    const ex = b.x - x, ey = b.y - y, rr = R + r, d2 = ex * ex + ey * ey;
    if (d2 >= rr * rr) return null;
    const d = Math.sqrt(d2) || 1e-9;
    const nx = ex / d, ny = ey / d;
    b.x = x + nx * rr; b.y = y + ny * rr;
    return { nx, ny };
  }

  stepPlane(b, w, live) {
    const main = w === this.main;
    b.vy -= G * DT;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > VMAX) { b.vx *= VMAX / sp; b.vy *= VMAX / sp; }
    b.x += b.vx * DT; b.y += b.vy * DT;

    let touched = false;
    for (const o of w.near(b.x, b.y)) {
      let c;
      if (o.ax !== undefined) {
        c = this.segContact(b, o.ax, o.ay, o.bx, o.by, o.r);
        if (c) { touched = true; const imp = this.resolve(b, c.nx, c.ny, o.e, o.mu); if (imp > 250) this.emit('wall', { imp, name: o.name, world: w.name, x: b.x, y: b.y }); }
      } else {
        c = this.circleContact(b, o.x, o.y, o.r);
        if (c) { touched = true; const imp = this.resolve(b, c.nx, c.ny, o.e, o.mu); if (imp > 250) this.emit(o.name === 'reactor' ? 'reactorHit' : 'rubber', { imp, world: w.name, x: b.x, y: b.y }); }
      }
    }
    for (const bp of w.bumpers) {
      const c = this.circleContact(b, bp.x, bp.y, bp.r);
      if (!c) continue;
      touched = true;
      this.resolve(b, c.nx, c.ny, bp.e, 0.05);
      if (live && this.time > bp.cool) {
        const vn = b.vx * c.nx + b.vy * c.ny;
        const add = Math.max(0, bp.kick - Math.max(0, vn) * 0.5);
        b.vx += c.nx * add; b.vy += c.ny * add;
        bp.cool = this.time + 0.06; bp.hitT = this.time;
        this.emit('bumper', { id: bp.id, world: w.name, nx: c.nx, ny: c.ny, ball: b });
      }
    }
    for (const s of w.slings) {
      const c = this.segContact(b, s.a[0], s.a[1], s.b[0], s.b[1], 4);
      if (!c) continue;
      touched = true;
      const imp = this.resolve(b, c.nx, c.ny, L.MAT.rubber.e, L.MAT.rubber.mu);
      if (live && imp > 70 && c.t > 0.12 && c.t < 0.88 && this.time > s.cool) {
        b.vx += c.nx * s.kick; b.vy += c.ny * s.kick;
        s.cool = this.time + 0.15; s.hitT = this.time;
        this.emit('sling', { id: s.id, ball: b });
      }
    }
    for (const t of w.standups) {
      const c = this.segContact(b, t.a[0], t.a[1], t.b[0], t.b[1], 4);
      if (!c) continue;
      touched = true;
      const imp = this.resolve(b, c.nx, c.ny, L.MAT.target.e, L.MAT.target.mu);
      if (imp > 60 && this.time > t.cool) { t.cool = this.time + 0.25; t.hitT = this.time; this.emit('standup', { id: t.id, world: w.name, ball: b }); }
    }
    for (const d of w.drops) {
      if (!d.up) continue;
      const c = this.segContact(b, d.a[0], d.a[1], d.b[0], d.b[1], 4);
      if (!c) continue;
      touched = true;
      const imp = this.resolve(b, c.nx, c.ny, L.MAT.target.e, L.MAT.target.mu);
      if (imp > 80 && c.ny < 0) { d.up = false; d.downT = this.time; this.emit('drop', { id: d.id, ball: b }); }
    }
    for (const g of w.gates) {
      const rx = b.x - g.a[0], ry = b.y - g.a[1];
      if (rx * g.block[0] + ry * g.block[1] <= 0) { // ball on the open side: it swings the gate
        const c0 = this.segDist(b, g.a, g.b);
        if (c0 < R + 4 && b.vx * g.block[0] + b.vy * g.block[1] > 0) g.swing = 1;
        continue;
      }
      if (b.vx * g.block[0] + b.vy * g.block[1] > 0) continue;
      const c = this.segContact(b, g.a[0], g.a[1], g.b[0], g.b[1], 3);
      if (c) { touched = true; this.resolve(b, c.nx, c.ny, L.MAT.metal.e, L.MAT.metal.mu); }
    }
    for (const f of w.flippers) {
      const ca = Math.cos(f.ang), sa = Math.sin(f.ang);
      const px = b.x - f.x, py = b.y - f.y;
      let t = (px * ca + py * sa) / f.len;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = f.x + ca * f.len * t, cy = f.y + sa * f.len * t;
      const rad = f.r0 + (f.r1 - f.r0) * t;
      const ex = b.x - cx, ey = b.y - cy, rr = R + rad, d2 = ex * ex + ey * ey;
      if (d2 >= rr * rr) continue;
      touched = true;
      const d = Math.sqrt(d2) || 1e-9, nx = ex / d, ny = ey / d;
      b.x = cx + nx * rr; b.y = cy + ny * rr;
      const qx = cx + nx * rad - f.x, qy = cy + ny * rad - f.y;
      const svx = -f.w * qy, svy = f.w * qx;
      const imp = this.resolve(b, nx, ny, Math.abs(f.w) > 0.5 ? L.FLIP.eMoving : L.FLIP.eStill, L.FLIP.grip, svx, svy);
      if (imp > 150) this.emit('flipperHit', { id: f.id, imp, world: w.name });
    }
    for (const s of w.saucers) {
      if (b.ignore === s.id && b.ignoreT > 0) continue;
      const dx = b.x - s.x, dy = b.y - s.y, d = Math.hypot(dx, dy);
      if (d < s.grab && Math.hypot(b.vx, b.vy) < 1500) {
        b.mode = 'held'; b.heldBy = s; b.heldWorld = w.name; b.hold = s.id === 'inkwell' ? 1.5 : s.id === 'vault' ? 2.0 : 3.3;
        b.fromX = b.x; b.fromY = b.y; b.heldT = 0; b.vx = b.vy = 0;
        this.emit('saucer', { id: s.id, ball: b, world: w.name });
        return;
      }
    }

    const sp2 = Math.hypot(b.vx, b.vy);
    b.still = sp2 < 12 ? b.still + DT : 0;
    if (b.y > 960 + 40 || b.y < -60 || b.x < -260 || b.x > 560) { // escaped: put it back in the shooter
      this.emit('escape', { x: b.x, y: b.y, world: w.name });
      b.mode = 'gone'; this.emit('drain', { ball: b, where: 'escape' });
      return;
    }
    this.sense(b, w);
    if (main) this.zonesMain(b); else this.zonesDeck(b);
  }

  segDist(b, a, c) {
    const dx = c[0] - a[0], dy = c[1] - a[1];
    let t = ((b.x - a[0]) * dx + (b.y - a[1]) * dy) / (dx * dx + dy * dy);
    t = clamp(t, 0, 1);
    return Math.hypot(b.x - a[0] - t * dx, b.y - a[1] - t * dy);
  }

  sense(b, w) {
    for (const s of w.sensors) {
      const inside = b.x >= s.x0 && b.x <= s.x1 && b.y >= s.y0 && b.y <= s.y1;
      const was = b.inside.has(s.id);
      if (inside && !was) {
        b.inside.add(s.id);
        if (s.dir === 'up' && b.vy <= 0) continue;
        if (s.dir === 'down' && b.vy >= 0) continue;
        if (s.id === 'spinner') this.emit('spinner', { spins: Math.max(1, Math.round(Math.abs(b.vy) / 45)), ball: b });
        else this.emit('sensor', { id: s.id, ball: b, world: w.name });
      } else if (!inside && was) b.inside.delete(s.id);
    }
  }

  inZone(b, z) { return b.x >= z.x0 && b.x <= z.x1 && b.y >= z.y0 && b.y <= z.y1; }

  zonesMain(b) {
    const Z = L.ZONES;
    if (b.y < Z.drainY && b.x < 488) {
      b.mode = 'gone';
      const where = b.x < 48 ? 'outlaneL' : b.x > 440 ? 'outlaneR' : 'center';
      this.emit('drain', { ball: b, where });
      return;
    }
    if (this.inZone(b, Z.rampMouth) && b.vy > 250) {
      const t = this.ramp.tangent(0);
      b.mode = 'rail'; b.s = 4; b.u = Math.max(0, b.vx * t[0] + b.vy * t[1]) * 0.92; b.madeRamp = false;
      this.emit('rampEnter', { ball: b, speed: b.u });
      return;
    }
    // Lodestone Lift plate: when lit, a ball crossing it heading up-left (a gauntlet toss)
    // is caught by the magnetic elevator and carried up to the Annex.
    if (this.liftLit && !this.tilted && this.inZone(b, Z.liftPlate) && b.vy > 0) {
      const ang = (Math.atan2(b.vy, b.vx) * 180) / Math.PI, sp = Math.hypot(b.vx, b.vy);
      if (ang > Z.liftPlate.a0 && ang < Z.liftPlate.a1 && sp > Z.liftPlate.vmin && !this.balls.some((o) => o !== b && (o.mode === 'deck' || o.mode === 'lift' || o.mode === 'pipe'))) {
        const p0 = this.lift.at(0);
        b.mode = 'lift'; b.animT = 0; b.animOff = [b.x - p0[0], b.y - p0[1]];
        this.emit('liftStart', { ball: b });
        return;
      }
    }
    if (this.kickbackLit && !this.tilted && this.inZone(b, Z.kickback) && b.vy < 0) {
      b.vx = L.KICKBACK.vx; b.vy = L.KICKBACK.vy; this.kickbackLit = false;
      this.emit('kickback', { ball: b });
      return;
    }
    if (this.inZone(b, Z.shooter) && Math.hypot(b.vx, b.vy) < 220 && b.vy <= 0) {
      b.mode = 'shooter';
      this.emit('shooterReturn', { ball: b });
    }
  }

  zonesDeck(b) {
    if (b.y < L.DECK.drainY) {
      b.mode = 'pipe'; b.animT = 0;
      this.emit('deckDrain', { ball: b });
    }
  }

  stepRail(b) {
    const t = this.ramp.tangent(b.s);
    const a = -(G * t[1] + GV * t[2]);
    b.u += a * DT;
    b.u -= b.u * L.RAMP.drag * DT;
    // wire friction only while it rolls: as a grip it held a slow ball for ever on the flat top
    // crossing (Noam 2026-12-11, Lights Out), where the slope pulls less than the friction
    if (Math.abs(b.u) > 30) b.u -= Math.sign(b.u) * Math.min(Math.abs(b.u), L.RAMP.rub * DT);
    // and should one still come to rest up there, the rail tips it on toward the inlane
    b.railStill = Math.abs(b.u) < 40 ? (b.railStill ?? 0) + DT : 0;
    if (b.railStill > 1) { b.u = 260; b.railStill = 0; this.emit('railStuck', { ball: b }); }
    b.s += b.u * DT;
    const p = this.ramp.at(b.s);
    b.x = p[0]; b.y = p[1]; b.h = p[2];
    if (!b.madeRamp && b.s > this.ramp.len * L.RAMP.madeAt) { b.madeRamp = true; this.emit('rampMade', { ball: b }); }
    if (b.s <= 0) { // rolled back out of the mouth
      const t0 = this.ramp.tangent(0), p0 = this.ramp.at(0);
      b.mode = 'play'; b.h = 0; b.x = p0[0]; b.y = p0[1] - 8;
      b.vx = t0[0] * b.u; b.vy = t0[1] * b.u - 60;
      this.emit('rampFail', { ball: b });
    } else if (b.s >= this.ramp.len) {
      const sp = Math.min(Math.abs(b.u), 650);
      const p1 = this.ramp.at(this.ramp.len);
      b.mode = 'play'; b.h = 0; b.x = p1[0]; b.y = p1[1];
      b.vx = L.RAMP.exitV[0] * sp; b.vy = L.RAMP.exitV[1] * sp;
      this.emit('rampExit', { ball: b });
    }
  }

  stepAnim(b, path, time, done) {
    b.animT += DT / time;
    const s = path.len * smooth(Math.min(1, b.animT));
    const p = path.at(s);
    b.x = p[0]; b.y = p[1]; b.h = p[2];
    // blend in from where the ball was caught (the lift plate is a zone, not a point)
    if (b.animOff) {
      const k = Math.max(0, 1 - b.animT / 0.2);
      b.x += b.animOff[0] * k; b.y += b.animOff[1] * k;
      if (k === 0) b.animOff = null;
    }
    if (b.animT >= 1) done();
  }

  landOnDeck(b) {
    const l = L.DECK.landing;
    b.mode = 'deck'; b.h = L.DECK_H; b.x = l.x; b.y = l.y; b.vx = l.vx; b.vy = l.vy; b.inside.clear();
    this.deckTime = L.DECK.timer;
    for (const f of this.deck.flippers) f.dead = false;
    this.emit('deckEnter', { ball: b });
  }

  exitPipe(b) {
    const e = L.PIPE.exit;
    b.mode = 'play'; b.h = 0; b.x = e.x; b.y = e.y; b.vx = e.vx; b.vy = e.vy; b.inside.clear();
    this.deckTime = 0;
    this.emit('pipeExit', { ball: b });
  }

  stepHeld(b) {
    const s = b.heldBy;
    b.heldT += DT;
    const k = Math.min(1, b.heldT / 0.12);
    b.x = b.fromX + (s.x - b.fromX) * k; b.y = b.fromY + (s.y - b.fromY) * k;
    b.hold -= DT;
    if (b.hold <= 0) {
      const jitter = (this.rng() - 0.5) * 6 * D2R;
      const c = Math.cos(jitter), sn = Math.sin(jitter);
      const dx = s.kickDir[0] * c - s.kickDir[1] * sn, dy = s.kickDir[0] * sn + s.kickDir[1] * c;
      b.mode = b.heldWorld === 'deck' ? 'deck' : 'play';
      b.vx = dx * s.kick; b.vy = dy * s.kick;
      b.ignore = s.id; b.ignoreT = 0.45;
      this.emit('eject', { id: s.id, ball: b });
    }
  }

  ballBall() {
    const bs = this.balls;
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], c = bs[j];
      const same = (a.mode === 'play' && c.mode === 'play') || (a.mode === 'deck' && c.mode === 'deck');
      const heldHit = (a.mode === 'held' && c.mode === 'play') || (c.mode === 'held' && a.mode === 'play');
      if (!same && !heldHit) continue;
      const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
      if (d >= 2 * R || d === 0) continue;
      const nx = dx / d, ny = dy / d, pen = 2 * R - d;
      const am = a.mode === 'held' ? 0 : 1, cm = c.mode === 'held' ? 0 : 1;
      const tot = am + cm || 1;
      a.x -= nx * pen * (am / tot); a.y -= ny * pen * (am / tot);
      c.x += nx * pen * (cm / tot); c.y += ny * pen * (cm / tot);
      const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
      if (rv >= 0) continue;
      const jimp = (-(1 + 0.9) * rv) / tot;
      if (am) { a.vx -= jimp * nx; a.vy -= jimp * ny; }
      if (cm) { c.vx += jimp * nx; c.vy += jimp * ny; }
      if (-rv > 200) this.emit('clack', { imp: -rv });
    }
  }

  resetDrops() { for (const d of this.main.drops) d.up = true; this.emit('dropsReset'); }
  dropsDown() { return this.main.drops.every((d) => !d.up); }
}

function smooth(t) { return t * t * (3 - 2 * t); }

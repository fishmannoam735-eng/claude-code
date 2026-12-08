// Flipper bot shared by the Node sims and the browser attract mode.
import * as L from './layout.js';

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Bot {
  constructor(t, rng, skill = {}) {
    this.t = t; this.rng = rng;
    this.miss = skill.miss ?? 0.06;
    this.gauntletUse = skill.gauntlet ?? 0.7;
    this.press = { left: 0, right: 0 };   // seconds left holding
    this.plan = new Map();                // ball id+flipper -> scheduled flip time
    this.shooterWait = 0;
    // Aiming (the balance sims' "average player"; the attract show leaves it off): when the game
    // wants a shot (want() names it), the bot sometimes catches a falling ball on a raised main
    // flipper, lets it settle, drops the flipper and flips as the ball rolls past the point that
    // sends it at that shot (aimFor), with a little error (aimErr, in bat lengths).
    this.cradleP = skill.cradle ?? 0;
    this.aimErr = skill.aimErr ?? 0.06;
    this.want = () => [];
    this.aimFor = null;                   // (flipperId, shots) -> aim point 0..1, or null
    this.cradle = { left: null, right: null };
    this.onFlip = null;                   // (flipper, ball, aim) for the shot-map sims
  }
  rel(f, b) {
    const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
    const px = b.x - f.x, py = b.y - f.y;
    const t = (px * ca + py * sa) / f.len;
    // signed distance above the bat (left normal for left-side bats, mirrored for right)
    const nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
    return { t, d: px * nx + py * ny };
  }
  endCradle(cr) {
    if (this.cradle[cr.f.side] !== cr) return;
    this.cradle[cr.f.side] = null;
    if (cr.phase === 'hold') { this.t.setFlip(cr.f.side, false); this.press[cr.f.side] = 0; }
  }
  tickCradle(cr, b, dt) {
    if (cr.b !== b) return;
    const { t: tt, d } = this.rel(cr.f, b);
    if (cr.phase === 'hold') {
      // the ball bounced away: give up the catch (the normal flipping takes over)
      if (cr.t > 0.3 && (d > 110 || tt < -1.3 || tt > 1.3)) { this.endCradle(cr); this.plan.delete(cr.key); return; }
      // settled in the crook: drop the flipper and choose where to hit the ball as it rolls down
      cr.calm = Math.hypot(b.vx, b.vy) < 60 && tt > -0.6 && tt < 0.4 ? cr.calm + dt : 0;   // (in the crook of the raised bat)
      if (cr.calm > 0.35) {
        const shots = this.want();
        let aim = this.aimFor ? this.aimFor(cr.f.id, shots) : null;
        if (aim == null) aim = 0.25 + this.rng() * 0.7;
        aim = Math.min(0.97, Math.max(0.05, aim + this.gauss() * this.aimErr));
        this.t.setFlip(cr.f.side, false); this.press[cr.f.side] = 0;
        cr.phase = 'roll'; cr.aim = aim; cr.t = 0;
      }
      return;
    }
    // rolling down the bat: flip at the aim point (or if it has left the bat)
    if (tt >= cr.aim || d > 60 || cr.t > 2) {
      this.t.setFlip(cr.f.side, true); this.press[cr.f.side] = 0.25;
      this.onFlip?.(cr.f, b, cr.aim, true);
      this.cradle[cr.f.side] = null; this.plan.delete(cr.key);
    }
  }
  gauss() { return Math.sqrt(-2 * Math.log(this.rng() + 1e-9)) * Math.cos(2 * Math.PI * this.rng()); }
  tick(dt) {
    const t = this.t;
    for (const side of ['left', 'right']) {
      if (this.press[side] > 0) { this.press[side] -= dt; if (this.press[side] <= 0) t.setFlip(side, false); }
    }
    for (const b of t.balls) {
      if (b.mode !== 'play' && b.mode !== 'deck') continue;
      const list = b.mode === 'play' ? t.main.flippers : t.deck.flippers;
      for (const f of list) {
        const key = b.id + f.id;
        const { t: tt, d } = this.rel(f, b);
        const cr = this.cradle[f.side];
        if (cr && cr.f === f && cr.b === b) { this.tickCradle(cr, b, dt); continue; }
        const near = tt > -0.2 && tt < 1.1 && d > -8 && d < 90 && b.vy < 120;
        if (!near) { this.plan.delete(key); continue; }
        // one decision per approach: skip it (miss / gauntlet unused) or aim at a point on the bat
        if (!this.plan.has(key)) {
          const use = f.gauntlet ? this.rng() < this.gauntletUse : this.rng() > this.miss;
          const catchIt = use && !f.gauntlet && b.mode === 'play' && this.cradleP > 0 && !this.cradle[f.side] && b.vy < -60 && this.want().length && this.rng() < this.cradleP;
          this.plan.set(key, use ? { aim: 0.25 + this.rng() * 0.7, lead: this.rng() * 0.05, catchIt } : null);
        }
        const p = this.plan.get(key);
        if (!p || this.press[f.side] > 0) continue;
        if (p.catchIt) {   // raise the flipper early and hold it: the ball rolls down into the crook
          const ca = Math.cos(f.rest), sa = Math.sin(f.rest), nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
          const vd = b.vx * nx + b.vy * ny, gap = d - L.BALL_R - f.r0;
          if (vd < -60 && gap / -vd < 0.22) {
            t.setFlip(f.side, true); this.press[f.side] = 1e9;
            this.cradle[f.side] = { f, b, key, t: 0, calm: 0, phase: 'hold' };
          }
          continue;
        }
        const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
        const nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
        const vd = b.vx * nx + b.vy * ny;                 // speed toward the bat (negative = approaching)
        const gap = d - L.BALL_R - f.r0;
        const ttc = vd < -60 ? gap / -vd : Infinity;      // time to contact for a falling ball
        const rolling = gap < 6;
        if ((rolling && tt >= p.aim) || ttc < p.lead + 0.012) {
          t.setFlip(f.side, true);
          this.press[f.side] = 0.2 + this.rng() * 0.1;
          this.plan.set(key, null);
          this.onFlip?.(f, b, p.aim, !!p.aimed);
        }
      }
    }
    for (const side of ['left', 'right']) { const cr = this.cradle[side]; if (cr && (cr.b.mode !== 'play' || (cr.t += dt) > 6)) this.endCradle(cr); }
    if (t.balls.some((b) => b.mode === 'shooter')) {
      this.shooterWait += dt;
      if (this.shooterWait > 0.4) { t.pull(0.72 + this.rng() * 0.28); t.release(); this.shooterWait = 0; }
    } else this.shooterWait = 0;
  }
}

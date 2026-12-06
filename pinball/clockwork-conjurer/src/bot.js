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
  }
  rel(f, b) {
    const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
    const px = b.x - f.x, py = b.y - f.y;
    const t = (px * ca + py * sa) / f.len;
    // signed distance above the bat (left normal for left-side bats, mirrored for right)
    const nx = -sa * Math.sign(f.dir), ny = ca * Math.sign(f.dir);
    return { t, d: px * nx + py * ny };
  }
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
        const near = tt > -0.2 && tt < 1.1 && d > -8 && d < 90 && b.vy < 120;
        if (!near) { this.plan.delete(key); continue; }
        // one decision per approach: skip it (miss / gauntlet unused) or aim at a point on the bat
        if (!this.plan.has(key)) {
          const use = f.gauntlet ? this.rng() < this.gauntletUse : this.rng() > this.miss;
          this.plan.set(key, use ? { aim: 0.25 + this.rng() * 0.7, lead: this.rng() * 0.05 } : null);
        }
        const p = this.plan.get(key);
        if (!p || this.press[f.side] > 0) continue;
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
        }
      }
    }
    if (t.balls.some((b) => b.mode === 'shooter')) {
      this.shooterWait += dt;
      if (this.shooterWait > 0.4) { t.pull(0.72 + this.rng() * 0.28); t.release(); this.shooterWait = 0; }
    } else this.shooterWait = 0;
  }
}

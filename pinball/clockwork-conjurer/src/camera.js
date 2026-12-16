// Standing-player POV camera. Fixed during play (auto-fit to the screen), a hard cut to
// an Annex close-up while the ball is on the deck, optional Follow view, nudge jolts.
import * as THREE from 'three';
import * as L from './layout.js';

const v = new THREE.Vector3();
// Camera elevation above the floor, degrees (lower = more like standing at the machine).
// ?elevL= / ?elevP= override them for trying angles.
const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const ELEV_L = +(Q.get('elevL') ?? 28), ELEV_P = +(Q.get('elevP') ?? 34);
const FOLLOW_ZOOM = +(Q.get('fz') ?? 0.8);   // follow view sits this much closer, always the same
const KEEP = 150;   // follow view: mm of table kept between the ball and the screen's bottom edge
const dirAt = (deg) => new THREE.Vector3(0, Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180));

export class CameraRig {
  constructor(camera, world) {
    this.cam = camera; this.world = world;
    this.mode = 'main';          // main | deck
    this.follow = false;
    this.shake = 0;
    this.shakeV = new THREE.Vector3();
    this.fTarget = null;
  }

  // Solve the look point (along the table axis) and distance so the near fit points sit
  // at `bottom` and nothing crosses `top` / `xLim` in NDC.
  solve(dir, fov, aspect, pts, bottomPts, { bottom, top, xLim }, centre) {
    const cam = this.cam, tg = this.world.tg;
    tg.updateMatrixWorld(true);
    const axis = new THREE.Vector3(0, 0, -1).transformDirection(tg.matrixWorld);
    const C = this.world.toWorld(centre[0], centre[1], centre[2] ?? 0);
    cam.fov = fov; cam.aspect = aspect; cam.updateProjectionMatrix();
    const T = new THREE.Vector3();
    const place = (u, D) => { T.copy(C).addScaledVector(axis, u); cam.position.copy(T).addScaledVector(dir, D); cam.lookAt(T); cam.updateMatrixWorld(true); };
    const ndc = (p) => v.copy(p).project(cam);
    const minY = (list) => Math.min(...list.map((p) => ndc(p).y));
    let lo = 150, hi = 9000, best = null;
    for (let it = 0; it < 26; it++) {
      const D = (lo + hi) / 2;
      // find u so the near points land at `bottom`
      let a = -1500, b = 1500;
      for (let k = 0; k < 28; k++) { const u = (a + b) / 2; place(u, D); if (minY(bottomPts) < bottom) b = u; else a = u; }
      const u = (a + b) / 2; place(u, D);
      let ok = true;
      for (const p of pts) {
        if (v.copy(p).applyMatrix4(cam.matrixWorldInverse).z > -cam.near) { ok = false; break; }
        const q = ndc(p); if (q.y > top || q.y < -1.2 || Math.abs(q.x) > xLim) { ok = false; break; }
      }
      if (ok) { hi = D; best = { u, D }; } else lo = D;
    }
    if (!best) best = { u: 0, D: hi };
    place(best.u, best.D);
    return { pos: cam.position.clone(), target: T.clone(), fov, D: best.D, u: best.u, C, axis };
  }

  fit(w, h) {
    const aspect = w / h, portrait = aspect < 1;
    const W = this.world;
    W.tg.updateMatrixWorld(true);
    const dir = dirAt(portrait ? ELEV_P : ELEV_L), fov = portrait ? 38 : 44;
    const P = (x, y, hh = 0) => W.toWorld(x, y, hh);
    const bottomPts = [P(90, 66), P(398, 66)];
    // a phone is narrow: frame the playfield itself and let the outer cabinet edges go off screen
    const [xa, xb] = portrait ? [-4, 528] : [-36, 560];
    const pts = [P(xa, 66, 40), P(xb, 66, 40), P(xa, 990, 60), P(xb, 990, 60), P(262, 1000, 70), ...bottomPts];
    // the giant dragon behind the Annex stays in frame (head and shoulders) on wide screens
    if (!portrait && W.dragonFit) pts.push(...W.dragonFit.map(([x, y, hh]) => P(x, y, hh)));
    const bottom = portrait ? -0.9 : -0.97, top = portrait ? 0.82 : 0.87;
    this.main = this.solve(dir, fov, aspect, pts, bottomPts, { bottom, top, xLim: 0.99 }, [262, 480]);
    this.followRange(this.main, bottomPts, [P(-20, 1000, 60), P(544, 1000, 60), P(262, 1000, 70)], bottom, top);
    // Annex close-up framing the whole deck
    const dp = [P(-225, 480, L.DECK_H), P(65, 480, L.DECK_H), P(-225, 765, L.DECK_H + 20), P(65, 765, L.DECK_H + 20)];
    const db = [P(-150, 480, L.DECK_H), P(-10, 480, L.DECK_H)];
    // (on wide screens the Annex close-up keeps the higher angle: lower, it would sit inside the cabinet)
    this.deck = this.solve(portrait ? dir : dirAt(35.6), fov, aspect, dp, db, { bottom: -0.78, top: 0.7, xLim: 0.9 }, [-80, 620, L.DECK_H]);
    this.portrait = portrait;
    this.apply(this.mode === 'deck' ? this.deck : this.main);
  }

  // Follow view: one fixed distance (FOLLOW_ZOOM of the main view); the camera only slides
  // along the table between uLow (flippers at the screen bottom) and uHigh (back wall at the top).
  followRange(s, bottomPts, topPts, bottom, top) {
    const cam = this.cam, T = new THREE.Vector3(), dir = s.pos.clone().sub(s.target).normalize();
    const place = (u) => { T.copy(s.C).addScaledVector(s.axis, u); cam.position.copy(T).addScaledVector(dir, s.D * FOLLOW_ZOOM); cam.lookAt(T); cam.updateMatrixWorld(true); };
    const ys = (list) => list.map((p) => v.copy(p).project(cam).y);
    const search = (ok) => { let a = s.u - 2000, b = s.u + 2000; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; } return a; };
    // bottom points sink as u grows: the largest u that keeps them on screen
    const uLow = search((u) => { place(u); return Math.min(...ys(bottomPts)) >= bottom; });
    // top points sink as u grows: the smallest u that brings them under `top`
    const uHigh = -search((nu) => { place(-nu); return Math.max(...ys(topPts)) > top; });
    this.fLow = Math.min(uLow, uHigh); this.fHigh = Math.max(uLow, Math.min(uHigh, uLow + 320));
    this.fDir = dir;
    // which table y sits on the screen's bottom edge at fLow and at fHigh (centre line), so
    // update() can tell how high the camera may sit and still show a given spot
    const edgeY = (u) => { place(u); let a = -800, b = 1400; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (v.copy(W.toWorld(262, m, 0)).project(cam).y < bottom) a = m; else b = m; } return a; };
    const W = this.world;
    this.fEdgeLow = edgeY(this.fLow); this.fEdgeHigh = edgeY(this.fHigh);
    this.apply(s);
  }

  apply(s) {
    this.cam.fov = s.fov; this.cam.updateProjectionMatrix();
    this.cam.position.copy(s.pos); this.cam.lookAt(s.target);
  }

  // A short glance at the chapter's targets while the Vault holds the ball (Noam asked for it
  // at the chapter start only): it eases in, holds on the shot, then eases back to the view.
  aimAt(points, dur = 2.6, lift = 0.27) {
    if (!points.length || !this.main) return;
    const c = new THREE.Vector3();
    for (const p of points) c.add(p);
    c.divideScalar(points.length);
    const spread = Math.max(...points.map((p) => p.distanceTo(c)));
    const dir = this.main.pos.clone().sub(this.main.target).normalize();
    const D = this.main.D * Math.min(0.85, 0.6 + spread / 600);   // closer for one shot, wider for several
    // look a little past the shot, so it sits in the lower part of the screen, clear of the title banner
    // (lift 0.27; Cinder is framed nearer the middle)
    const look = c.clone().addScaledVector(this.main.axis, D * lift);
    this.aim = { t: 0, dur, target: look, pos: look.clone().addScaledVector(dir, D) };
  }

  jolt(dx, amp = 6) { this.shake = 0.35; this.shakeV.set(dx * amp, amp * 0.5, -amp); }

  update(dt, balls) {
    const free = balls.filter((b) => b.mode !== 'gone');
    const deckOnly = free.some((b) => b.mode === 'deck' || (b.mode === 'held' && b.heldWorld === 'deck')) && !free.some((b) => b.mode === 'play');
    const want = deckOnly ? 'deck' : 'main';
    if (want !== this.mode) this.mode = want;  // hard cut, never a swoop
    let base = this.mode === 'deck' ? this.deck : this.main, look;
    if (this.follow && this.mode === 'main') {
      // Gentle follow: no zoom, no sideways drift. The goal steps through a dead zone, and a
      // slow critically damped spring (speed-capped) slides the camera up and down the table.
      const inPlay = free.filter((q) => q.mode === 'play');
      const range = this.fHigh - this.fLow;
      let goal = this.fLow;
      if (inPlay.length === 1) {
        const b = inPlay[0];
        const k = Math.max(0, Math.min(1, (b.y - 300) / 520));
        goal = b.vy < -700 && b.y < 650 ? this.fLow : this.fLow + k * range;   // heading for the flippers: go back early
      }
      // Never lose the ball (Noam: "the ball runs down and the camera misses it"): the camera
      // sits no higher than keeps each ball, and where a falling ball will be 0.4 s ahead,
      // KEEP mm above the screen's bottom edge.
      let cap = this.fHigh;
      const per = (this.fEdgeHigh - this.fEdgeLow) / Math.max(1, range);   // table mm per mm of slide
      for (const b of inPlay) {
        const ahead = b.y + Math.min(0, b.vy) * 0.4;
        cap = Math.min(cap, this.fLow + (ahead - KEEP - this.fEdgeLow) / per);
      }
      cap = Math.max(this.fLow, cap);
      this.fTarget ??= { u: this.fLow, v: 0, goal: this.fLow };
      const f = this.fTarget;
      if (Math.abs(goal - f.goal) > range * 0.35 || goal === this.fLow) f.goal = goal;
      f.goal = Math.min(f.goal, cap);
      const w = f.goal === this.fLow && f.u > f.goal ? 3.2 : 1.8;   // returning to the flippers is a little quicker
      // gentle to set off (never a lurch); braking may be firmer, so a fast return stops at the goal
      const want = w * w * (f.goal - f.u) - 2 * w * f.v, lim = want * f.v < 0 ? 9000 : 1200;
      const acc = Math.max(-lim, Math.min(lim, want));
      f.v = Math.max(-380, Math.min(380, f.v + acc * dt));
      // above the cap: come down with the ball, as fast as it falls (the eye is on the ball,
      // so this reads as following it, not as the camera moving)
      if (f.u > cap) f.v = Math.max(-2500, f.v - 9000 * dt, Math.min(f.v, -(f.u - cap) * 10));   // (≤ 9 m/s²: no jolt)
      f.u += f.v * dt;
      if (f.u < this.fLow) { f.u = this.fLow; f.v = Math.max(0, f.v); }   // never below the flipper view
      const T = base.C.clone().addScaledVector(base.axis, f.u);
      this.cam.position.copy(T).addScaledVector(this.fDir, base.D * FOLLOW_ZOOM);
      this.cam.lookAt(T);
      look = T;
    } else {
      this.fTarget = null;
      this.apply(base);
      look = base.target.clone();
    }
    if (this.aim) {
      const a = this.aim, ease = (x) => x * x * (3 - 2 * x);
      a.t += dt;
      const w = a.t < 0.7 ? ease(a.t / 0.7) : ease(Math.max(0, Math.min(1, (a.dur - a.t) / 0.7)));
      if (a.t >= a.dur || this.mode !== 'main') this.aim = null;
      else { this.cam.position.lerp(a.pos, w); this.cam.lookAt(look.lerp(a.target, w)); }
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const k = this.shake / 0.35;
      this.cam.position.addScaledVector(this.shakeV, k * Math.sin(this.shake * 60));
    }
  }
}

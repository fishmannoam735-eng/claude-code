// Standing-player POV camera. Fixed during play (auto-fit to the screen), a hard cut to
// an Annex close-up while the ball is on the deck, optional Follow view, nudge jolts.
import * as THREE from 'three';
import * as L from './layout.js';

const v = new THREE.Vector3();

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
    const dirP = new THREE.Vector3(0, 0.8, 0.6).normalize(), dirL = new THREE.Vector3(0, 0.58, 0.81).normalize();
    const dir = portrait ? dirP : dirL, fov = portrait ? 38 : 44;
    const P = (x, y, hh = 0) => W.toWorld(x, y, hh);
    const bottomPts = [P(90, 66), P(398, 66)];
    const pts = [P(-36, 66, 40), P(560, 66, 40), P(-36, 990, 60), P(560, 990, 60), P(262, 1000, 70), ...bottomPts];
    this.main = this.solve(dir, fov, aspect, pts, bottomPts, { bottom: portrait ? -0.9 : -0.97, top: portrait ? 0.82 : 0.87, xLim: 0.99 }, [262, 480]);
    // Annex close-up framing the whole deck
    const dp = [P(-225, 480, L.DECK_H), P(65, 480, L.DECK_H), P(-225, 765, L.DECK_H + 20), P(65, 765, L.DECK_H + 20)];
    const db = [P(-150, 480, L.DECK_H), P(-10, 480, L.DECK_H)];
    this.deck = this.solve(dir, fov, aspect, dp, db, { bottom: -0.78, top: 0.7, xLim: 0.9 }, [-80, 620, L.DECK_H]);
    this.portrait = portrait;
    this.apply(this.mode === 'deck' ? this.deck : this.main);
  }

  apply(s) {
    this.cam.fov = s.fov; this.cam.updateProjectionMatrix();
    this.cam.position.copy(s.pos); this.cam.lookAt(s.target);
  }

  jolt(dx, amp = 6) { this.shake = 0.35; this.shakeV.set(dx * amp, amp * 0.5, -amp); }

  update(dt, balls) {
    const free = balls.filter((b) => b.mode !== 'gone');
    const deckOnly = free.some((b) => b.mode === 'deck' || (b.mode === 'held' && b.heldWorld === 'deck')) && !free.some((b) => b.mode === 'play');
    const want = deckOnly ? 'deck' : 'main';
    if (want !== this.mode) this.mode = want;  // hard cut, never a swoop
    let base = this.mode === 'deck' ? this.deck : this.main;
    if (this.follow && this.mode === 'main' && free.length) {
      const b = free.find((q) => q.mode === 'play') ?? free[0];
      const zoom = b.y < 300 || b.vy < -200 ? (this.portrait ? 0.95 : 0.9) : 0.62;
      const ty = Math.max(this.main.u - 120, Math.min(this.main.u + 600, (b.y + b.vy * 0.28) - 480));
      const tx = (262 + (b.x - 262) * 0.1) - 262;
      this.fTarget ??= { u: this.main.u, x: 0, z: 1 };
      const rate = b.vy < 0 ? 9 : 4;
      this.fTarget.u += (Math.max(this.main.u, ty) - this.fTarget.u) * Math.min(1, dt * rate);
      if (b.y > 250) this.fTarget.x += (tx - this.fTarget.x) * Math.min(1, dt * 1.6);
      this.fTarget.z += (zoom - this.fTarget.z) * Math.min(1, dt * 4);
      const T = base.C.clone().addScaledVector(base.axis, this.fTarget.u).add(new THREE.Vector3(this.fTarget.x, 0, 0));
      const dir = base.pos.clone().sub(base.target).normalize();
      this.cam.position.copy(T).addScaledVector(dir, base.D * this.fTarget.z);
      this.cam.lookAt(T);
    } else {
      this.fTarget = null;
      this.apply(base);
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const k = this.shake / 0.35;
      this.cam.position.addScaledVector(this.shakeV, k * Math.sin(this.shake * 60));
    }
  }
}

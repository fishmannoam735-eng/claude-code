import * as THREE from 'three';
import { heightAt } from './terrain';
import { colliders } from './collision';

// Something to swing at: a straw training dummy on a post that rocks when
// struck, a burst of straw and sparks where the blade connects, and a pale
// trail behind the sword during each cut.

export class Dummy {
  readonly group = new THREE.Group();
  private sway = new THREE.Vector2(); // tilt about x and z (radians)
  private swayVel = new THREE.Vector2();
  private straw: THREE.MeshStandardMaterial;
  private flash = 0;
  readonly base = new THREE.Vector3();
  readonly radius = 0.26;
  hits = 0;

  constructor(x: number, z: number) {
    const y = heightAt(x, z);
    this.base.set(x, y, z);
    this.group.position.copy(this.base);

    const wood = new THREE.MeshStandardMaterial({ color: 0x5b4532, roughness: 0.9 });
    this.straw = new THREE.MeshStandardMaterial({ color: 0x9a7f52, roughness: 1, emissive: 0xffb070, emissiveIntensity: 0 });
    const rope = new THREE.MeshStandardMaterial({ color: 0x3a3026, roughness: 1 });

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.rotation.z = rz;
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    // Post, driven into a mound of earth.
    add(new THREE.CylinderGeometry(0.055, 0.07, 1.95, 8), wood, 0, 0.95, 0);
    add(new THREE.CylinderGeometry(0.32, 0.42, 0.14, 10), rope, 0, 0.03, 0);
    // Arms: a cross beam with straw bundles.
    add(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 6), wood, 0, 1.42, 0, Math.PI / 2);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.075, 0.06, 0.34, 8), this.straw, s * 0.36, 1.42, 0, Math.PI / 2);
    // Body: a stuffed sack, bound with rope.
    add(new THREE.CylinderGeometry(0.2, 0.24, 0.72, 12), this.straw, 0, 1.18, 0);
    for (const h of [0.92, 1.2, 1.46]) add(new THREE.TorusGeometry(0.225, 0.018, 5, 14), rope, 0, h, 0).rotation.x = Math.PI / 2;
    // Head.
    add(new THREE.SphereGeometry(0.14, 12, 9), this.straw, 0, 1.72, 0);

    colliders.circle(x, z, 0.3);
  }

  /** Knock it: dir is the horizontal direction of the blow, power ~1 light, ~1.8 heavy. */
  hit(dir: THREE.Vector3, power: number) {
    // Tilt away from the blow: about x for a push along z, about z for x.
    this.swayVel.x += dir.z * 2.6 * power;
    this.swayVel.y += -dir.x * 2.6 * power;
    this.flash = 1;
    this.hits++;
  }

  update(dt: number) {
    // A stiff spring: rocks back and settles in about a second.
    const k = 90;
    const c = 7;
    this.swayVel.x += (-k * this.sway.x - c * this.swayVel.x) * dt;
    this.swayVel.y += (-k * this.sway.y - c * this.swayVel.y) * dt;
    this.sway.x += this.swayVel.x * dt;
    this.sway.y += this.swayVel.y * dt;
    this.group.rotation.set(this.sway.x, 0, this.sway.y);
    this.flash = Math.max(0, this.flash - dt * 6);
    this.straw.emissiveIntensity = this.flash * 0.5;
  }

  /** The body's axis (world space), for hit tests. */
  axis(a: THREE.Vector3, b: THREE.Vector3) {
    a.copy(this.base).y += 0.75;
    b.copy(this.base).y += 1.85;
  }
}

/** Shortest distance between segments p1-q1 and p2-q2; writes the closest point on the first to `at`. */
export function segSegDist(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3, at: THREE.Vector3): number {
  const d1 = q1.clone().sub(p1);
  const d2 = q2.clone().sub(p2);
  const r = p1.clone().sub(p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  const c = d1.dot(r);
  const b = d1.dot(d2);
  const den = a * e - b * b;
  let s = den > 1e-9 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
  let t = (b * s + f) / e;
  if (t < 0) {
    t = 0;
    s = THREE.MathUtils.clamp(-c / a, 0, 1);
  } else if (t > 1) {
    t = 1;
    s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
  }
  at.copy(p1).addScaledVector(d1, s);
  const other = p2.clone().addScaledVector(d2, t);
  return at.distanceTo(other);
}

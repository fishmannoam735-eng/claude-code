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

/** Little bright bits thrown out where a blow lands. */
export class Burst {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private col: Float32Array;
  private next = 0;
  private readonly N = 64;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 3);
    this.vel = new Float32Array(this.N * 3);
    this.life = new Float32Array(this.N);
    this.col = new Float32Array(this.N * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({
      size: 0.045,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }

  emit(at: THREE.Vector3, dir: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const j = this.next;
      this.next = (this.next + 1) % this.N;
      this.pos.set([at.x, at.y, at.z], j * 3);
      const s = 1.5 + Math.random() * 3;
      this.vel[j * 3] = dir.x * s + (Math.random() - 0.5) * 2.4;
      this.vel[j * 3 + 1] = Math.random() * 2.6;
      this.vel[j * 3 + 2] = dir.z * s + (Math.random() - 0.5) * 2.4;
      this.life[j] = 0.35 + Math.random() * 0.35;
    }
  }

  update(dt: number) {
    for (let j = 0; j < this.N; j++) {
      if (this.life[j] <= 0) {
        this.col[j * 3] = this.col[j * 3 + 1] = this.col[j * 3 + 2] = 0;
        continue;
      }
      this.life[j] -= dt;
      this.vel[j * 3 + 1] -= 9 * dt;
      for (let k = 0; k < 3; k++) {
        this.vel[j * 3 + k] *= 1 - 2.5 * dt;
        this.pos[j * 3 + k] += this.vel[j * 3 + k] * dt;
      }
      const f = Math.max(0, Math.min(1, this.life[j] / 0.3));
      this.col[j * 3] = 1.6 * f;
      this.col[j * 3 + 1] = 1.05 * f;
      this.col[j * 3 + 2] = 0.55 * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

/** A fading ribbon between the blade's base and tip over the last few frames. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly N = 14;
  private pos: Float32Array;
  private col: Float32Array;
  private samples: { a: THREE.Vector3; b: THREE.Vector3; age: number }[] = [];

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 2 * 3);
    this.col = new Float32Array(this.N * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i < this.N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  /** Call every frame; `on` while the cut is live. */
  update(dt: number, on: boolean, a: THREE.Vector3, b: THREE.Vector3) {
    for (const s of this.samples) s.age += dt;
    if (on) {
      const s = this.samples.length >= this.N ? this.samples.pop()! : { a: new THREE.Vector3(), b: new THREE.Vector3(), age: 0 };
      s.a.copy(a);
      s.b.copy(b);
      s.age = 0;
      this.samples.unshift(s);
    }
    // Fade over a fifth of a second.
    while (this.samples.length && this.samples[this.samples.length - 1].age > 0.2) this.samples.pop();
    const n = this.samples.length;
    this.mesh.visible = n >= 2;
    for (let i = 0; i < this.N; i++) {
      const s = this.samples[Math.min(i, n - 1)];
      if (!s) break;
      this.pos.set([s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z], i * 6);
      const f = i < n ? Math.max(0, 1 - s.age / 0.2) * (1 - i / this.N) : 0;
      // Brighter towards the tip.
      this.col.set([0.25 * f, 0.22 * f, 0.2 * f, 0.9 * f, 0.8 * f, 0.68 * f], i * 6);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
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

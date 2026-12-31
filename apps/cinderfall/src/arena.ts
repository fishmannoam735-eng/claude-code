import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise';
import { photoMaterial } from './photos';
import { scanMesh, scanSize } from './scans';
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

    // The scanned bark, stretched fine and long, passes for straw and for rope.
    const wood = photoMaterial('bark', { color: 0x9a8570 });
    this.straw = photoMaterial('bark', { color: 0xffdca0, emissive: 0xffb070, emissiveIntensity: 0 });
    this.straw.color.multiplyScalar(2.7);
    const rope = photoMaterial('bark', { color: 0x6b5a48 });
    const r = mulberry32(77);
    const R = (a: number, b: number) => a + (b - a) * r();

    const add = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
      const m = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!, mat);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    };
    const grain = (g: THREE.BufferGeometry, u: number, v: number) => {
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const o = r() * 5;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u + o, uv.getY(i) * v + o);
      return g;
    };
    /** A bundle: round, bulging between its bindings, uneven. */
    const bundle = (outline: [number, number][], u: number, v: number) => {
      const curve = new THREE.SplineCurve(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.LatheGeometry(curve.getPoints(14), 16);
      const p = g.attributes.position as THREE.BufferAttribute;
      const o = r() * 9;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const k = 1 + 0.05 * Math.sin(a * 2 + o) + 0.035 * Math.sin(a * 5 + p.getY(i) * 6 + o);
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      return grain(g, u, v);
    };
    /** Loose ends of straw, sticking out all round. */
    const tuft = (n: number, rad: number, len: number, spread: number) =>
      Array.from({ length: n }, () => {
        const l = len * R(0.55, 1.15);
        const g = new THREE.ConeGeometry(R(0.004, 0.009), l, 3, 1, true).translate(0, l / 2, 0);
        return g.rotateX(R(0.1, spread)).rotateY(R(0, 6.3)).translate(R(-rad, rad) * 0.7, 0, R(-rad, rad) * 0.7);
      });
    const hoop = (rad: number, y: number, tilt = 0) => grain(new THREE.TorusGeometry(rad, 0.014, 5, 16).rotateX(Math.PI / 2 + tilt).translate(0, y, 0), 14, 0.4);

    // Post and cross beam, rough-hewn.
    const beam = (a: number, b: number, len: number) => grain(new THREE.CylinderGeometry(a, b, len, 9, 3), 1, len * 1.2);
    add([beam(0.05, 0.07, 2.02).translate(0, 0.94, 0), beam(0.038, 0.045, 1.24).rotateZ(Math.PI / 2).rotateY(0.05).translate(0, 1.42, 0)], wood);
    // The body, the head, and both arms, with straw standing out at every end.
    const arms: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const g = bundle([[0.03, 0], [0.075, 0.03], [0.082, 0.14], [0.066, 0.2], [0.08, 0.28], [0.06, 0.36], [0.03, 0.38]], 2, 0.5);
      arms.push(g.rotateZ((-s * Math.PI) / 2).translate(s * 0.18, 1.42, 0));
      for (const t of tuft(16, 0.05, 0.13, 0.5)) arms.push(t.rotateZ((-s * Math.PI) / 2).translate(s * 0.54, 1.42, 0));
    }
    const body = bundle([[0.1, 0.72], [0.17, 0.78], [0.19, 0.88], [0.178, 0.97], [0.2, 1.08], [0.215, 1.2], [0.205, 1.31], [0.225, 1.4], [0.19, 1.49], [0.08, 1.55], [0.065, 1.58]], 4, 1.1);
    const head = bundle([[0.065, 1.56], [0.09, 1.61], [0.108, 1.68], [0.112, 1.76], [0.1, 1.84], [0.062, 1.9], [0.01, 1.915]], 3, 0.6);
    add([body, head, ...arms, ...tuft(34, 0.2, 0.17, 0.7).map((g) => g.rotateX(Math.PI).translate(0, 0.83, 0)), ...tuft(14, 0.05, 0.12, 0.8).map((g) => g.translate(0, 1.86, 0))], this.straw);
    add([hoop(0.184, 0.965, 0.05), hoop(0.184, 0.985, -0.03), hoop(0.21, 1.3, 0.06), hoop(0.21, 1.32, -0.04), hoop(0.075, 1.575), hoop(0.078, 1.59, 0.08)], rope);
    // An old shield hung on its left arm, and stones wedging the post.
    const shield = scanMesh('shield', true);
    shield.scale.setScalar(0.72);
    shield.position.set(0.42, 0.62, 0.13);
    shield.rotation.set(-0.06, 0.12, 0.07);
    this.group.add(shield);
    for (let i = 0; i < 6; i++) {
      const s = scanMesh(i % 2 ? 'block' : 'flat', true);
      s.scale.setScalar(R(0.26, 0.36) / Math.max(...scanSize(i % 2 ? 'block' : 'flat')));
      s.position.set(Math.sin(i * 1.05) * 0.17, -0.03, Math.cos(i * 1.05) * 0.17);
      s.rotation.y = r() * 6;
      this.group.add(s);
    }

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

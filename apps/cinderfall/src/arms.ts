import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { photoMaterial } from './photos';

// What the enemies carry and wear, built in code: a chipped sword, a flanged
// mace, a tall shield, the boss's greatsword, crown and torn cape. Weapons
// stand on the middle of the grip with the blade along +Y and the crossguard
// along X; the shield stands along Y and faces +Z. Metres.

export type Weapon = 'sword' | 'mace' | 'greatsword';

/** From the middle of the grip to where it starts to hurt, and to where it stops (the greatsword's last hand's width forgives). */
export const REACH: Record<Weapon, [number, number]> = { sword: [0.14, 0.92], mace: [0.38, 0.94], greatsword: [0.24, 1.08] };

function seeded(s: number) {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const join = (list: THREE.BufferGeometry[]) =>
  mergeGeometries(list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(a)) n.deleteAttribute(a);
    return n;
  }))!;

/** A double-edged blade from y0 to y1, `w` wide and `t` thick, with bites out of its edges. `snapped`: no point left. */
function blade(y0: number, y1: number, w: number, t: number, bites: number, snapped: boolean, seed: number) {
  const r = seeded(seed);
  const n = 34;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const v = i / n;
    const y = y0 + (y1 - y0) * v;
    const point = snapped ? 1 : Math.min(1, (1 - v) / 0.13);
    const taper = (1 - v * 0.24) * Math.max(0.001, point);
    const edge = () => (w / 2) * taper * (1 - (r() < bites && v < 0.9 ? 0.14 + r() * 0.24 : r() * 0.05));
    const [a, b] = [edge(), edge()];
    const th = (t / 2) * Math.max(0.06, taper);
    // Snapped off: the end runs across at a slant.
    const lean = snapped && i === n ? w * 0.9 : 0;
    for (const [x, z, s] of [[-a, 0, 1], [-w * 0.16 * taper, th, 0.6], [0, th * 0.55, 0.5], [w * 0.16 * taper, th, 0.4], [b, 0, 0], [w * 0.16 * taper, -th, 0.4], [0, -th * 0.55, 0.5], [-w * 0.16 * taper, -th, 0.6]]) {
      pos.push(x, y + (x / w) * lean, z);
      uv.push(s * w * 3, y * 1.3);
    }
  }
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 8; k++) {
      const a = i * 8 + k;
      const b = i * 8 + ((k + 1) % 8);
      idx.push(a, b, b + 8, a, b + 8, a + 8);
    }
  for (let k = 1; k < 7; k++) idx.push(n * 8, n * 8 + k, n * 8 + k + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

const rod = (r0: number, r1: number, y0: number, y1: number, seg = 8) => new THREE.CylinderGeometry(r1, r0, y1 - y0, seg).translate(0, (y0 + y1) / 2, 0);

export interface ArmsMats {
  iron: THREE.MeshStandardMaterial;
  wrap: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
}
export const armsMats = (dark: boolean): ArmsMats => ({
  iron: photoMaterial('rust', { color: dark ? 0x8d8580 : 0xe0d8ce, metalness: 0.65, roughness: 0.8 }),
  wrap: photoMaterial('bark', { color: 0x4a3a30, roughness: 1 }),
  wood: photoMaterial('bark', { color: new THREE.Color(1.5, 1.15, 0.85), roughness: 1 }),
});

export function weapon(kind: Weapon, m: ArmsMats) {
  const metal: THREE.BufferGeometry[] = [];
  const wrap: THREE.BufferGeometry[] = [];
  if (kind === 'sword') {
    metal.push(blade(0.1, 0.92, 0.074, 0.014, 0.3, true, 5));
    metal.push(new THREE.BoxGeometry(0.2, 0.022, 0.026).rotateZ(0.05).translate(0.004, 0.1, 0));
    metal.push(new THREE.IcosahedronGeometry(0.028, 1).translate(0, -0.12, 0));
    wrap.push(rod(0.015, 0.016, -0.1, 0.09));
  } else if (kind === 'greatsword') {
    metal.push(blade(0.17, 1.36, 0.135, 0.024, 0.22, false, 11));
    // A crossguard of two hooked arms, and a spiked pommel.
    for (const s of [-1, 1]) {
      const arm = new THREE.CatmullRomCurve3([[0, 0.15], [0.09, 0.155], [0.17, 0.19], [0.2, 0.26]].map(([x, y]) => new THREE.Vector3(x * s, y, 0)));
      metal.push(new THREE.TubeGeometry(arm, 8, 0.019, 6));
      metal.push(new THREE.ConeGeometry(0.02, 0.07, 6).translate(0.2 * s, 0.29, 0));
    }
    metal.push(new THREE.OctahedronGeometry(0.045).translate(0, 0.16, 0));
    metal.push(new THREE.ConeGeometry(0.034, 0.1, 6).rotateX(Math.PI).translate(0, -0.23, 0));
    metal.push(new THREE.IcosahedronGeometry(0.036, 1).translate(0, -0.175, 0));
    wrap.push(rod(0.019, 0.02, -0.15, 0.14));
  } else {
    // A flanged mace: seven blades round an iron head, a spike on top.
    metal.push(rod(0.016, 0.018, 0.1, 0.72), rod(0.034, 0.03, 0.69, 0.87, 10));
    const f = new THREE.Shape();
    f.moveTo(0.02, 0.68).lineTo(0.062, 0.715).lineTo(0.1, 0.78).lineTo(0.064, 0.845).lineTo(0.02, 0.875).closePath();
    for (let i = 0; i < 7; i++)
      metal.push(new THREE.ExtrudeGeometry(f, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }).translate(0, 0, -0.004).rotateY((i / 7) * Math.PI * 2));
    metal.push(new THREE.ConeGeometry(0.024, 0.08, 7).translate(0, 0.91, 0));
    metal.push(rod(0.026, 0.026, 0.1, 0.115), rod(0.027, 0.02, -0.13, -0.1));
    wrap.push(rod(0.017, 0.018, -0.1, 0.1));
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(join(metal), m.iron), new THREE.Mesh(join(wrap), m.wrap));
  return g;
}

/** A tall shield, 0.6 by 1.1 m, bowed round him: planks bound in iron, split at one corner. */
export function tallShield(m: ArmsMats) {
  const W = 0.3;
  const H = 0.56;
  /** Half its width at a height -1..1: square at the shoulders, drawn in below. */
  const half = (v: number) => W * (v > 0.82 ? 1 - ((v - 0.82) / 0.18) ** 2 * 0.22 : v < -0.1 ? 1 - ((-0.1 - v) / 0.9) ** 2 * 0.72 : 1);
  const at = (u: number, v: number, out = 0) => new THREE.Vector3(u * half(v), v * H, -((u * half(v)) ** 2) * 1.5 + out);
  const iron: THREE.BufferGeometry[] = [];
  const face = (out: number, flip: boolean) => {
    const g = new THREE.PlaneGeometry(2, 2, 10, 14);
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i);
      const v = p.getY(i);
      // Planks: a groove between each and the next.
      const q = at(u, v, out - (Math.abs(((u * 2.5 + 5.5) % 1) - 0.5) < 0.12 ? 0.004 : 0));
      p.setXYZ(i, q.x, q.y, q.z);
      uv.setXY(i, u * 0.42 + Math.floor(u * 2.5 + 0.5) * 0.17, v * 0.5);
    }
    if (flip) for (let i = 0, x = g.index!; i < x.count; i += 3) { const a = x.getX(i); x.setX(i, x.getX(i + 1)); x.setX(i + 1, a); }
    g.computeVertexNormals();
    return g;
  };
  const rim = [];
  for (let i = 0; i <= 12; i++) rim.push(at(1, 1 - (i / 12) * 2));
  for (let i = 0; i <= 12; i++) rim.push(at(-1, -1 + (i / 12) * 2));
  iron.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true, 'catmullrom', 0.2), 60, 0.013, 5));
  // Two bands across, studded, and the boss in the middle.
  for (const v of [0.52, -0.38]) {
    const band = Array.from({ length: 9 }, (_, i) => at(-1 + i / 4, v, 0.012));
    iron.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(band), 12, 0.02, 4));
    for (const u of [-0.8, -0.4, 0, 0.4, 0.8]) iron.push(new THREE.IcosahedronGeometry(0.018, 0).translate(...at(u, v, 0.034).toArray()));
  }
  iron.push(new THREE.SphereGeometry(0.085, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0.07 * H, -0.004));
  iron.push(new THREE.ConeGeometry(0.02, 0.07, 6).rotateX(Math.PI / 2).translate(0, 0.07 * H, 0.105));
  const g = new THREE.Group();
  g.add(new THREE.Mesh(join([face(0.012, false), face(-0.012, true)]), m.wood), new THREE.Mesh(join(iron), m.iron));
  return g;
}

/** A crown of burnt iron, `rad` across the middle: a band and eight spikes, some of them broken. */
export function crown(rad: number, m: ArmsMats) {
  const r = seeded(3);
  const parts: THREE.BufferGeometry[] = [];
  const band = new THREE.CylinderGeometry(rad * 1.02, rad, 0.045, 24, 1, true);
  parts.push(band, new THREE.CylinderGeometry(rad * 0.99, rad * 0.97, 0.045, 24, 1, true).scale(-1, 1, 1));
  parts.push(new THREE.TorusGeometry(rad * 1.02, 0.007, 5, 24).rotateX(Math.PI / 2).translate(0, 0.022, 0), new THREE.TorusGeometry(rad, 0.007, 5, 24).rotateX(Math.PI / 2).translate(0, -0.022, 0));
  for (let i = 0; i < 9; i++) {
    const h = i % 4 === 2 ? 0.05 : 0.12 + r() * 0.07;
    const g = new THREE.ConeGeometry(0.02, h, 4);
    g.scale(1, 1, 0.55);
    g.translate(0, h / 2, 0).rotateX(0.16 + r() * 0.12).rotateZ((r() - 0.5) * 0.2);
    g.translate(0, 0.015, rad).rotateY((i / 9) * Math.PI * 2);
    parts.push(g);
  }
  return new THREE.Mesh(join(parts), m.iron);
}

const COLS = 7;
const ROWS = 9;
/**
 * A torn cape: a net of points hung from his shoulders, falling and dragging
 * behind him as he moves. It lives in the world, not on his bones.
 */
const _spine = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

export class Cape {
  readonly mesh: THREE.Mesh;
  private at: THREE.Vector3[] = [];
  private was: THREE.Vector3[] = [];
  private fresh = true;
  private pins: THREE.Vector3[] = [];
  private time = 0;

  /**
   * `spine`: the bone it hangs from. `pin(u)`: where along the shoulders
   * (-1..1), in that bone's space.
   */
  constructor(private spine: THREE.Object3D, pin: (u: number) => THREE.Vector3, private long: number, private wide: number) {
    for (let c = 0; c < COLS; c++) this.pins.push(pin((c / (COLS - 1)) * 2 - 1));
    for (let i = 0; i < COLS * ROWS; i++) {
      this.at.push(new THREE.Vector3());
      this.was.push(new THREE.Vector3());
    }
    const g = new THREE.PlaneGeometry(1, 1, COLS - 1, ROWS - 1);
    // Cloth with a ragged hem and a few rents, burnt at the edges.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d')!;
    const r = seeded(21);
    const im = x.createImageData(256, 256);
    const hem = Array.from({ length: 33 }, () => r());
    for (let py = 0; py < 256; py++)
      for (let px = 0; px < 256; px++) {
        const u = (px / 256) * 32;
        const k = Math.floor(u);
        const edge = 256 * (0.8 + 0.2 * (hem[k] * (1 - (u - k)) + hem[k + 1] * (u - k)) * (0.6 + 0.4 * hem[(k * 7) % 33]));
        const side = Math.min(px, 255 - px) - 4 - 6 * hem[Math.floor(py / 9)];
        const rent = Math.abs(px - 88 - Math.sin(py * 0.05) * 5) - Math.max(0, (py - 170) * 0.07);
        const rent2 = Math.abs(px - 176 - Math.sin(py * 0.07) * 4) - Math.max(0, (py - 205) * 0.1);
        const inside = Math.min(edge - py, side, rent + 0.01, rent2 + 0.01);
        const weave = 0.8 + 0.2 * ((px + py) % 3 === 0 ? 1 : 0) + 0.18 * (r() - 0.5);
        const burnt = Math.min(1, Math.max(0.25, inside / 16)) * (1 - 0.35 * (py / 256));
        const i = (py * 256 + px) * 4;
        im.data[i] = 78 * weave * burnt;
        im.data[i + 1] = 34 * weave * burnt;
        im.data[i + 2] = 28 * weave * burnt;
        im.data[i + 3] = inside > 0 ? 255 : 0;
      }
    x.putImageData(im, 0, 0);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** He has been put somewhere else: let it hang afresh. */
  reset() {
    this.fresh = true;
  }

  /** `back`: the way behind him, `at` the middle of him on the ground (world). */
  update(dt: number, at: THREE.Vector3, back: THREE.Vector3, size: number) {
    this.spine.updateWorldMatrix(true, false);
    this.time += dt;
    // Which way his back faces now, from the line of his shoulders.
    _spine.setFromMatrixPosition(this.spine.matrixWorld);
    const spineY = _spine.y;
    _a.copy(this.pins[0]).applyMatrix4(this.spine.matrixWorld);
    _b.copy(this.pins[COLS - 1]).applyMatrix4(this.spine.matrixWorld).sub(_a);
    const wide = Math.hypot(_b.x, _b.z);
    if (wide > 0.15) {
      const s = (_b.z * back.x - _b.x * back.z < 0 ? -1 : 1) / wide;
      back.set(back.x + _b.z * s * 2, 0, back.z - _b.x * s * 2).normalize();
    }
    const lx = -back.z;
    const lz = back.x;
    const drop = (this.long * size) / (ROWS - 1);
    const across = (this.wide * size) / (COLS - 1);
    const i = (c: number, r: number) => r * COLS + c;
    for (let c = 0; c < COLS; c++) {
      const p = this.at[i(c, 0)].copy(this.pins[c]).applyMatrix4(this.spine.matrixWorld);
      if (!this.fresh && p.distanceTo(this.was[i(c, 0)]) > 2) this.fresh = true;
      this.was[i(c, 0)].copy(p);
    }
    if (this.fresh)
      for (let r = 1; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          this.at[i(c, r)].copy(this.at[i(c, 0)]).addScaledVector(back, 0.05 * r * size).y -= drop * r;
          this.was[i(c, r)].copy(this.at[i(c, r)]);
        }
    this.fresh = false;
    const h = Math.min(dt, 1 / 30);
    for (let r = 1; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const p = this.at[i(c, r)];
        const w = this.was[i(c, r)];
        const vx = (p.x - w.x) * 0.95;
        const vy = (p.y - w.y) * 0.95;
        const vz = (p.z - w.z) * 0.95;
        w.copy(p);
        const gust = Math.sin(this.time * 2.1 + c * 0.7 + r * 0.5) * 0.9 + Math.sin(this.time * 0.9 + r) * 0.7;
        p.x += vx + (back.x * 0.6 + lx * 0.5) * gust * h * h;
        p.z += vz + (back.z * 0.6 + lz * 0.5) * gust * h * h;
        p.y += vy - 9.8 * h * h;
      }
    const hold = (a: THREE.Vector3, b: THREE.Vector3, len: number, pinned: boolean) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 1e-4;
      const k = (d - len) / d;
      const ka = pinned ? 0 : 0.5;
      const kb = pinned ? 1 : 0.5;
      a.x += dx * k * ka;
      a.y += dy * k * ka;
      a.z += dz * k * ka;
      b.x -= dx * k * kb;
      b.y -= dy * k * kb;
      b.z -= dz * k * kb;
    };
    for (let n = 0; n < 5; n++) {
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          if (r) hold(this.at[i(c, r - 1)], this.at[i(c, r)], drop, r === 1);
          if (c && r) hold(this.at[i(c - 1, r)], this.at[i(c, r)], across * (1 + r * 0.045), false);
        }
      // Behind his back (which twists and leans) and legs, and off the ground.
      for (let r = 1; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          const p = this.at[i(c, r)];
          const up = Math.min(1, Math.max(0, (p.y - at.y) / Math.max(0.3, spineY - at.y)));
          let dx = p.x - at.x - (_spine.x - at.x) * up;
          let dz = p.z - at.z - (_spine.z - at.z) * up;
          // Not off past his shoulder.
          const side = dx * lx + dz * lz;
          const over = side - Math.min(0.42 * size, Math.max(-0.42 * size, side));
          p.x -= lx * over;
          p.z -= lz * over;
          dx -= lx * over;
          dz -= lz * over;
          const behind = dx * back.x + dz * back.z;
          const u = (dx * lx + dz * lz) / (0.34 * size);
          const least = 0.25 * size * Math.sqrt(Math.max(0, 1 - u * u * 0.8));
          if (p.y > at.y + 0.3 && behind < least) {
            p.x += back.x * (least - behind);
            p.z += back.z * (least - behind);
          }
          p.y = Math.max(p.y, at.y + 0.03);
        }
    }
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    this.at.forEach((p, k) => pos.setXYZ(k, p.x, p.y, p.z));
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Masonry laid stone by stone: walls with pointed arches and broken tops,
// columns of stacked drums, graves, and paving. All of it takes its colour
// from the corners of each stone, over one scanned rock surface.

type Rnd = () => number;
const span = (r: Rnd, a: number, b: number) => a + (b - a) * r();

/** An opening: its middle, half its width, how high its sides stand, and how far the point rises over them. */
export interface Arch {
  x: number;
  half: number;
  spring: number;
  rise: number;
}

/** Collects stones into one shape. */
export class Masonry {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  /** `fine`: stones have worn edges (44 triangles), otherwise plain blocks (12). */
  constructor(private r: Rnd, private fine: boolean) {}

  /** A stone of size w, h, d whose middle is at (x, y, z), turned by `turn` in the wall's plane. */
  stone(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, turn = 0, wear = 1) {
    const { pos, nor, uv, col, idx, r } = this;
    const base = pos.length / 3;
    const half = [w / 2, h / 2, d / 2];
    const b = this.fine ? Math.min(0.045 * wear, w * 0.2, h * 0.2) : 0;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const u0 = r() * 7;
    const v0 = r() * 7;
    const warm = span(r, -0.035, 0.05);
    const shift: number[][] = [];
    for (let k = 0; k < 8; k++) shift.push([span(r, -1, 1), span(r, -1, 1), span(r, -1, 1)].map((q) => q * 0.016 * wear));
    // Three corners' worth of points at each of the eight corners: one for each face there.
    for (let k = 0; k < 8; k++) {
      const sg = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
      for (let axis = 0; axis < 3; axis++) {
        const p = [0, 1, 2].map((a) => sg[a] * (half[a] - (a === axis ? 0 : b)) + shift[k][a]);
        const n = [0, 1, 2].map((a) => (a === axis ? sg[a] : 0));
        pos.push(x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c, z + p[2]);
        nor.push(n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]);
        // One slanting projection for every face, so the picture runs on round the worn edges.
        uv.push(u0 + (p[0] + p[2] * 0.55) / 1.9, v0 + (p[1] + p[2] * 0.5) / 1.9);
        const t = tint * (1 - 0.12 * (sg[1] < 0 ? 1 : 0));
        col.push(t * (1 + warm), t, t * (1 - warm));
      }
    }
    const at = (k: number, axis: number) => base + k * 3 + axis;
    const tri = (i: number, j: number, k: number, out: number[]) => {
      // Wound to face outwards, whichever way it was named.
      const P = (n: number) => [pos[n * 3], pos[n * 3 + 1], pos[n * 3 + 2]];
      const [A, B, C] = [P(i), P(j), P(k)];
      const e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      const f = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const nn = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (nn[0] * out[0] + nn[1] * out[1] + nn[2] * out[2] >= 0) idx.push(i, j, k);
      else idx.push(i, k, j);
    };
    const quad = (i: number, j: number, k: number, l: number) => {
      const out = [0, 1, 2].map((a) => nor[i * 3 + a] + nor[j * 3 + a] + nor[k * 3 + a] + nor[l * 3 + a]);
      tri(i, j, k, out);
      tri(i, k, l, out);
    };
    for (let axis = 0; axis < 3; axis++) {
      const a = 1 << ((axis + 1) % 3);
      const e = 1 << ((axis + 2) % 3);
      for (const side of [0, 1 << axis]) quad(at(side, axis), at(side | a, axis), at(side | a | e, axis), at(side | e, axis));
      if (!b) continue;
      // The four edges along this axis, between the two faces that meet there.
      const f1 = (axis + 1) % 3;
      const f2 = (axis + 2) % 3;
      for (const k of [0, a, e, a | e]) quad(at(k, f1), at(k | (1 << axis), f1), at(k | (1 << axis), f2), at(k, f2));
    }
    if (b) for (let k = 0; k < 8; k++) tri(at(k, 0), at(k, 1), at(k, 2), [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1]);
  }

  /**
   * A wall along x, from -len/2 to len/2, standing at y 0 with its middle at
   * z 0. `top(x)` is how high it still stands there.
   */
  wall(len: number, depth: number, top: (x: number) => number, arches: Arch[] = [], tone = 1, course = 0.42) {
    const { r } = this;
    // Fewer, larger stones where they are plain ones.
    const wide = this.fine ? 1 : 1.5;
    course *= this.fine ? 1 : 1.35;
    const ring = 0.44;
    const shape = arches.map((a) => {
      const c = (a.rise * a.rise - a.half * a.half) / (2 * a.half);
      return { ...a, c, R: a.half + c };
    });
    /** Half the width of the hole in the courses at height y, ring of stones and all. */
    const hole = (a: (typeof shape)[number], y: number) => {
      if (y < a.spring) return a.half + ring;
      const k = (a.R + ring) ** 2 - (y - a.spring) ** 2;
      return k > 0 ? Math.max(0, Math.sqrt(k) - a.c) : 0;
    };
    let highest = 0;
    for (let x = -len / 2; x <= len / 2; x += 0.5) highest = Math.max(highest, top(x));
    // How high it is built so far, every 10 cm along: nothing is laid on air.
    const built = new Float32Array(Math.ceil(len * 10) + 1);
    const cell = (x: number) => Math.min(built.length - 1, Math.max(0, Math.round((x + len / 2) * 10)));
    const held = (x: number, y: number) =>
      built[cell(x)] > y - 0.1 || shape.some((a) => Math.abs(x - a.x) < a.half + ring && top(a.x) > a.spring + a.rise && y > a.spring && y < a.spring + a.rise + ring + course);
    for (let y = 0; y < highest; ) {
      const h = course * span(r, 0.82, 1.2);
      const mid = y + h / 2;
      // The stretches of this course between the openings.
      const cuts: [number, number][] = [];
      let from = -len / 2 + span(r, 0, 0.35);
      for (const a of shape) {
        const w = hole(a, mid);
        if (!w) continue;
        cuts.push([from, a.x - w]);
        from = a.x + w;
      }
      cuts.push([from, len / 2 - span(r, 0, 0.35)]);
      for (const [a, b] of cuts) {
        for (let x = a; x < b - 0.1; ) {
          let w = span(r, 0.5, 1.15) * wide;
          if (b - x - w < 0.35) w = b - x;
          const cx = x + w / 2;
          const over = top(cx) - mid;
          x += w;
          if (over < 0 || (over < course * 1.3 && r() < 0.35)) continue;
          if (!held(cx, y) || !(held(cx - w * 0.3, y) || held(cx + w * 0.3, y))) continue;
          built.fill(y + h, cell(cx - w / 2), cell(cx + w / 2) + 1);
          // Sooty at the foot, paler where the rain reaches.
          const tint = tone * span(r, 0.62, 1) * (0.72 + 0.28 * Math.min(1, mid / 1.4));
          this.stone(cx, mid, span(r, -0.03, 0.03), w + 0.012, h + 0.012, depth + span(r, -0.05, 0.05), tint);
        }
      }
      y += h;
    }
    for (const a of shape) {
      const deep = depth + 0.16;
      for (const s of [-1, 1]) {
        const rows = Math.max(1, Math.round(a.spring / 0.5));
        for (let i = 0; i < rows; i++) {
          const h = a.spring / rows;
          const x = a.x + s * (a.half + ring / 2);
          if (top(x) < (i + 0.5) * h) break;
          const cap = i === rows - 1;
          this.stone(x, (i + 0.5) * h, 0, ring + (cap ? 0.2 : 0.02), h + 0.01, deep + (cap ? 0.16 : 0), tone * span(r, 0.75, 1.05));
        }
        // The arc: stones like slices, up to the point.
        const end = Math.acos(Math.min(1, a.c / a.R));
        const n = Math.max(4, Math.round((end * a.R) / 0.5));
        for (let i = 0; i < n; i++) {
          const t = ((i + 0.5) / n) * end;
          const x = Math.cos(t) * (a.R + ring / 2) - a.c;
          const y = a.spring + Math.sin(t) * (a.R + ring / 2);
          // Broken off once the wall beside it is gone.
          if (top(a.x + s * x) < y - 0.3) break;
          this.stone(a.x + s * x, y, 0, ring, (end * (a.R + ring / 2)) / n + 0.03, deep, tone * span(r, 0.75, 1.05), s * t);
        }
      }
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/** A broken skyline: high at `peak` (-1..1 along the wall), falling away in steps to its ends. */
export function skyline(r: Rnd, len: number, high: number, low: number, peak: number) {
  const steps = Array.from({ length: 12 }, () => span(r, -0.55, 0.55));
  return (x: number) => {
    const u = (x / len) * 2;
    const d = Math.abs(u - peak) / (1 + Math.abs(peak));
    const k = Math.floor(((u + 1) / 2) * 11.99);
    return low + (high - low) * Math.max(0, 1 - d * d * 1.25) + (steps[Math.min(11, Math.max(0, k))] ?? 0) * Math.min(1, high / 4);
  };
}

const plain = (g: THREE.BufferGeometry, v: number, warm = 0.02) => {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([v * (1 + warm), v, v * (1 - warm)], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};
const join = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** A column of drums, `h` high; the top one is broken off unless `whole`. */
export function columnGeometry(r: Rnd, h: number, whole: boolean, fine: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  const m = new Masonry(r, fine);
  m.stone(0, 0.2, 0, 1.7, 0.42, 1.7, 0.7, 0, 1.6);
  m.stone(0, 0.5, 0, 1.45, 0.2, 1.45, 0.8, 0, 1.3);
  const seg = fine ? 18 : 10;
  const drum = (rad: number, tall: number) => {
    const b = 0.035;
    const g = new THREE.LatheGeometry(
      [[0.001, 0], [rad - b, 0], [rad, b], [rad, tall - b], [rad - b, tall], [0.001, tall]].map(([x, y]) => new THREE.Vector2(x, y)),
      seg,
    );
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const p = g.attributes.position as THREE.BufferAttribute;
    const u0 = r() * 5;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 2, u0 + p.getY(i) / 1.9);
    return g;
  };
  let y = 0.6;
  while (y < h - 0.2) {
    const tall = Math.min(span(r, 0.65, 1.05), h - y);
    const rad = 0.62 - 0.07 * (y / 7);
    const g = drum(rad, tall);
    const last = y + tall >= h - 0.21;
    if (last && !whole) {
      // Sheared off at a slant, unevenly.
      const p = g.attributes.position as THREE.BufferAttribute;
      const a = r() * 6.3;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) < tall * 0.5) continue;
        const cut = (p.getX(i) * Math.cos(a) + p.getZ(i) * Math.sin(a)) * 0.55 + Math.sin(p.getX(i) * 9 + a) * 0.07;
        p.setY(i, Math.max(0.1, p.getY(i) + cut - 0.1));
      }
      g.computeVertexNormals();
    }
    g.rotateY(r() * 6.3);
    g.translate(span(r, -0.03, 0.03), y, span(r, -0.03, 0.03));
    parts.push(plain(g, span(r, 0.7, 1.02)));
    y += tall;
  }
  if (whole) {
    m.stone(0, h + 0.1, 0, 1.4, 0.24, 1.4, 0.85, 0, 1.4);
    m.stone(0, h + 0.36, 0, 1.75, 0.3, 1.75, 0.8, 0, 1.6);
  }
  parts.push(m.build());
  return join(parts);
}

/** Loose drums, blocks: what fell. */
export function rubbleGeometry(r: Rnd, fine: boolean) {
  const m = new Masonry(r, fine);
  m.stone(0, 0, 0, 1, 0.55, 0.7, 1, 0, 1.8);
  return m.build();
}

/** A thick, worn headstone about a metre tall. Four kinds. */
export function graveGeometry(r: Rnd, kind: number, fine: boolean) {
  const s = new THREE.Shape();
  const w = span(r, 0.31, 0.38);
  const h = span(r, 0.72, 0.95);
  if (kind === 0) {
    s.moveTo(-w, -0.3).lineTo(w, -0.3).lineTo(w, h);
    s.absarc(0, h, w, 0, Math.PI, false);
  } else if (kind === 1) {
    // Shouldered.
    s.moveTo(-w, -0.3).lineTo(w, -0.3).lineTo(w, h).lineTo(w * 0.72, h);
    s.absarc(0, h, w * 0.72, 0, Math.PI, false);
    s.lineTo(-w, h);
  } else if (kind === 2) {
    // Pointed.
    s.moveTo(-w, -0.3).lineTo(w, -0.3).lineTo(w, h * 0.9);
    s.quadraticCurveTo(w * 0.95, h * 1.25, 0, h * 1.5);
    s.quadraticCurveTo(-w * 0.95, h * 1.25, -w, h * 0.9);
  } else {
    // A cross.
    const a = 0.105;
    const y = h * 0.98;
    s.moveTo(-a * 1.5, -0.3).lineTo(a * 1.5, -0.3).lineTo(a, y - a).lineTo(w, y - a * 1.15).lineTo(w, y + a * 1.15).lineTo(a, y + a);
    s.lineTo(a * 1.15, y + w * 0.95).lineTo(-a * 1.15, y + w * 0.95).lineTo(-a, y + a).lineTo(-w, y + a * 1.15).lineTo(-w, y - a * 1.15).lineTo(-a, y - a);
  }
  s.closePath();
  const deep = kind === 3 ? 0.13 : 0.16;
  const bev = fine ? { bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.022, bevelSegments: 2 } : { bevelEnabled: false };
  const parts: THREE.BufferGeometry[] = [new THREE.ExtrudeGeometry(s, { depth: deep, curveSegments: fine ? 12 : 6, ...bev })];
  if (kind !== 3) {
    // A raised rim round a sunk face, and a small cross cut in relief.
    const f = deep + (fine ? 0.025 : 0);
    const inner = s.getPoints(fine ? 14 : 6).map((p) => new THREE.Vector2(p.x * 0.99, p.y * 0.99));
    const rim = new THREE.Shape(inner);
    rim.holes.push(new THREE.Path(inner.map((p) => new THREE.Vector2(p.x * 0.8, p.y > 0 ? p.y * 0.93 - 0.01 : 0.12)).reverse()));
    parts.push(new THREE.ExtrudeGeometry(rim, { depth: 0.03, bevelEnabled: false }).translate(0, 0, f));
    const bar = (bw: number, bh: number, y: number) => new THREE.BoxGeometry(bw, bh, 0.03).translate(0, y, f + 0.012);
    parts.push(bar(0.045, 0.34, h * 0.86), bar(0.2, 0.045, h * 0.94));
    for (let i = 0; i < 3; i++) parts.push(bar(w * span(r, 0.8, 1.15), 0.02, h * 0.56 - i * 0.085));
  }
  const g = join(parts);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const u0 = r() * 5;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (p.getX(i) + p.getZ(i) * Math.abs(n.getX(i))) / 1.1, u0 + p.getY(i) / 1.1);
  g.translate(0, 0, -deep / 2);
  return plain(g, span(r, 0.55, 0.85), -0.015);
}

/** Paving stones: broken slabs about a metre across. */
export function flagGeometries(r: Rnd, fine: boolean) {
  return [4, 5, 4, 5].map((n) => {
    const s = new THREE.Shape();
    const off = r() * 6;
    for (let i = 0; i < n; i++) {
      const a = off + ((i + span(r, -0.3, 0.3)) / n) * Math.PI * 2;
      const d = span(r, 0.4, 0.62);
      const x = Math.cos(a) * d * 1.12;
      const y = Math.sin(a) * d;
      if (i) s.lineTo(x, y);
      else s.moveTo(x, y);
    }
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, ...(fine ? { bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 1 } : { bevelEnabled: false }) });
    g.rotateX(-Math.PI / 2).translate(0, -0.06, 0);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.7 + off, uv.getY(i) / 1.7);
    return plain(g, 1, 0);
  });
}

/** An iron fire bowl on four bowed legs, its rim at 1.3 m. */
export function brazierGeometry(fine: boolean) {
  const seg = fine ? 20 : 10;
  const bowl = new THREE.LatheGeometry(
    [[0.06, 0.93], [0.24, 0.96], [0.38, 1.06], [0.46, 1.24], [0.5, 1.25], [0.5, 1.29], [0.44, 1.29], [0.34, 1.12], [0.0, 1.06]].map(([x, y]) => new THREE.Vector2(x, y)),
    seg,
  );
  const parts: THREE.BufferGeometry[] = [bowl];
  const ring = (rad: number, y: number) => new THREE.TorusGeometry(rad, 0.018, 5, seg).rotateX(Math.PI / 2).translate(0, y, 0);
  parts.push(ring(0.33, 0.82), ring(0.27, 0.34));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    const path = new THREE.CatmullRomCurve3(
      ([[0.44, 1.2], [0.36, 0.85], [0.26, 0.45], [0.31, 0.12], [0.42, 0]] as const).map(([d, y]) => new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d)),
    );
    parts.push(new THREE.TubeGeometry(path, fine ? 8 : 4, 0.026, 5));
  }
  return join(parts);
}

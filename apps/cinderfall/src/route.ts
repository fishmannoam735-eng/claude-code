// The first level's way through the world: a sunken road from the ledge, down
// through a ruined yard and the ravine, up to a hollow with a bonfire, and
// through a gate of fog to a round court before the cathedral. The land is
// shaped to it (terrain.ts), nothing scattered lands on it (props.ts), and
// nobody walks off it (collision.ts).

interface Node {
  x: number;
  z: number;
  /** Half the road's width here, the ground's height, and how high the banks stand over it. */
  w: number;
  y: number;
  bank: number;
}

const NODES: Node[] = [
  { x: 0, z: 4, w: 14.5, y: 6, bank: 0 },
  { x: -19, z: 6, w: 5.5, y: 5.4, bank: 1.5 },
  { x: -34, z: 4, w: 7, y: 3.2, bank: 4 },
  { x: -47, z: -8, w: 11, y: 1.4, bank: 4.5 },
  { x: -57, z: -27, w: 6.5, y: -4, bank: 5 },
  { x: -61, z: -47, w: 10, y: -11, bank: 6 },
  { x: -66, z: -66, w: 7, y: -5, bank: 6 },
  { x: -73, z: -80, w: 8, y: 0.6, bank: 5 },
  { x: -77, z: -92, w: 4.2, y: 1.6, bank: 5.5 },
  { x: -77.9, z: -94.8, w: 4.2, y: 1.8, bank: 5.5 },
];

/** The boss's court. */
export const ARENA = { x: -81.6, z: -107, r: 16, y: 2 };
/** The gate of fog: where it stands, half its width, and the way through it (a unit vector, inwards). */
export const GATE = { x: -77, z: -92, half: 4.2, nx: -0.295, nz: -0.955 };

interface Sample extends Node {
  /** Metres from the start. */
  s: number;
}

const samples: Sample[] = [];
{
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  let s = 0;
  for (let i = 0; i < NODES.length - 1; i++) {
    const p = [NODES[Math.max(0, i - 1)], NODES[i], NODES[i + 1], NODES[Math.min(NODES.length - 1, i + 2)]];
    const n = Math.max(2, Math.round(Math.hypot(p[2].x - p[1].x, p[2].z - p[1].z) / 1.5));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n;
      const e = t * t * (3 - 2 * t);
      const mix = (f: 'w' | 'y' | 'bank') => p[1][f] + (p[2][f] - p[1][f]) * e;
      const x = cr(p[0].x, p[1].x, p[2].x, p[3].x, t);
      const z = cr(p[0].z, p[1].z, p[2].z, p[3].z, t);
      const last = samples[samples.length - 1];
      if (last) s += Math.hypot(x - last.x, z - last.z);
      // Off the ledge the width closes at once, or the road would be as wide as the terrace half way down.
      samples.push({ x, z, w: i === 0 ? Math.max(5.5, p[1].w - (p[1].w - p[2].w) * Math.min(1, t * 2)) : mix('w'), y: mix('y'), bank: mix('bank'), s });
    }
  }
}
export const ROAD: readonly Sample[] = samples;

const BOX = { x0: -128, x1: 46, z0: -154, z1: 50 };

export interface RoadAt {
  /** Metres outside the road's edge (negative: on it). */
  d: number;
  y: number;
  bank: number;
}
const out: RoadAt = { d: 99, y: 0, bank: 0 };
const dist = new Float32Array(samples.length + 1);

/** Where (x, z) lies against the road. The answer is shared: read it before asking again. */
export function roadAt(x: number, z: number): RoadAt {
  out.d = 99;
  if (x < BOX.x0 || x > BOX.x1 || z < BOX.z0 || z > BOX.z1) return out;
  let best = 99;
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const p = samples[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz) - p.w;
    dist[i] = d;
    if (d < best) best = d;
  }
  const da = Math.hypot(x - ARENA.x, z - ARENA.z) - ARENA.r;
  dist[n] = da;
  if (da < best) best = da;
  out.d = best;
  // Height and bank from everything nearly as close, so they never step.
  let sw = 0;
  let sy = 0;
  let sb = 0;
  for (let i = 0; i <= n; i++) {
    const e = dist[i] - best;
    if (e > 6) continue;
    // The court is one shape against the road's many samples: it counts for as many.
    const k = Math.exp(-e * 1.1) * (i === n ? 9 : 1);
    sw += k;
    sy += k * (i === n ? ARENA.y : samples[i].y);
    // The court lies open towards the cathedral.
    sb += k * (i === n ? 5 * Math.min(1, Math.max(0, (z + 118) / 10)) : samples[i].bank);
  }
  out.y = sy / sw;
  out.bank = sb / sw;
  return out;
}

/** Bring a body of radius r at p back onto the road. */
export function keepOnRoad(p: { x: number; z: number }, r: number) {
  for (let k = 0; k < 3; k++) {
    const over = roadAt(p.x, p.z).d + r;
    if (over <= 0) return;
    const e = 0.15;
    const gx = roadAt(p.x + e, p.z).d - roadAt(p.x - e, p.z).d;
    const gz = roadAt(p.x, p.z + e).d - roadAt(p.x, p.z - e).d;
    const g = Math.hypot(gx, gz) || 1;
    p.x -= (gx / g) * over;
    p.z -= (gz / g) * over;
  }
}

/** The road's edge, walked round every `gap` metres or so: points just outside it, each with the way out. */
export function roadEdge(gap: number, off: number) {
  const pts: { x: number; z: number; nx: number; nz: number }[] = [];
  const add = (x: number, z: number, nx: number, nz: number) => {
    const px = x + nx * off;
    const pz = z + nz * off;
    if (roadAt(px, pz).d < off - 0.4) return; // inside another part of it
    if (pts.some((q) => Math.hypot(q.x - px, q.z - pz) < gap * 0.6)) return;
    pts.push({ x: px, z: pz, nx, nz });
  };
  let next = 0;
  samples.forEach((p, i) => {
    if (i === 0) {
      for (let a = 0; a < Math.PI * 2; a += gap / p.w) add(p.x + Math.cos(a) * p.w, p.z + Math.sin(a) * p.w, Math.cos(a), Math.sin(a));
      return;
    }
    if (p.s < next) return;
    next = p.s + gap;
    const a = samples[i - 1];
    const b = samples[Math.min(samples.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / l;
    const nz = (b.x - a.x) / l;
    add(p.x + nx * p.w, p.z + nz * p.w, nx, nz);
    add(p.x - nx * p.w, p.z - nz * p.w, -nx, -nz);
  });
  for (let a = 0; a < Math.PI * 2; a += gap / ARENA.r)
    add(ARENA.x + Math.cos(a) * ARENA.r, ARENA.z + Math.sin(a) * ARENA.r, Math.cos(a), Math.sin(a));
  return pts;
}

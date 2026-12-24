// Flat (top-down) collision: the player is a circle on the ground, and every
// solid thing is a circle, a thick line segment or a rotated box. Stored in a
// grid so each frame only checks what is nearby.

import { keepOnRoad, GATE } from './route';

type Shape =
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'segment'; ax: number; az: number; bx: number; bz: number; r: number }
  | { kind: 'box'; x: number; z: number; hw: number; hd: number; cos: number; sin: number };

const CELL = 16;

class Colliders {
  private grid = new Map<string, Shape[]>();
  /** The fog stands in the gate: nobody passes (but one walking through it on purpose). */
  gateShut = true;

  private add(shape: Shape, minX: number, minZ: number, maxX: number, maxZ: number) {
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const k = `${cx},${cz}`;
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(shape);
      }
  }

  circle(x: number, z: number, r: number) {
    this.add({ kind: 'circle', x, z, r }, x - r, z - r, x + r, z + r);
  }

  segment(ax: number, az: number, bx: number, bz: number, r: number) {
    this.add(
      { kind: 'segment', ax, az, bx, bz, r },
      Math.min(ax, bx) - r,
      Math.min(az, bz) - r,
      Math.max(ax, bx) + r,
      Math.max(az, bz) + r,
    );
  }

  /** Box centred at (x, z), half sizes hw (along x) and hd (along z), turned by rot (radians, like rotation.y). */
  box(x: number, z: number, hw: number, hd: number, rot: number) {
    const ext = Math.hypot(hw, hd);
    this.add(
      { kind: 'box', x, z, hw, hd, cos: Math.cos(rot), sin: Math.sin(rot) },
      x - ext,
      z - ext,
      x + ext,
      z + ext,
    );
  }

  private walls: { x: number; z: number; hw: number; hd: number; cos: number; sin: number; top: (along: number) => number }[] = [];

  /** A wall the camera must not look through; `top` is how high it stands (in the world) at a place along it. */
  screen(x: number, z: number, hw: number, hd: number, rot: number, top: (along: number) => number) {
    this.walls.push({ x, z, hw, hd, cos: Math.cos(rot), sin: Math.sin(rot), top });
  }

  /** How much of the way from a to b is clear of walls, 0..1. */
  sight(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
    let clear = 1;
    for (const w of this.walls) {
      if (Math.hypot(w.x - a.x, w.z - a.z) > w.hw + 12) continue;
      for (let i = 1; i / 20 <= clear; i++) {
        const t = i / 20;
        const dx = a.x + (b.x - a.x) * t - w.x;
        const dz = a.z + (b.z - a.z) * t - w.z;
        const lx = dx * w.cos - dz * w.sin;
        const lz = dx * w.sin + dz * w.cos;
        if (Math.abs(lx) < w.hw + 0.2 && Math.abs(lz) < w.hd + 0.2 && a.y + (b.y - a.y) * t < w.top(lx) + 0.2) {
          clear = (i - 1) / 20;
          break;
        }
      }
    }
    return clear;
  }

  /** Push a circle of radius r at p out of everything it overlaps, and keep it on the road. Mutates p. */
  resolve(p: { x: number; z: number }, r: number, throughGate = false) {
    this.solid(p, r);
    keepOnRoad(p, r);
    if (this.gateShut && !throughGate) {
      const dx = p.x - GATE.x;
      const dz = p.z - GATE.z;
      const deep = dx * GATE.nx + dz * GATE.nz;
      const side = Math.abs(-dx * GATE.nz + dz * GATE.nx);
      const by = r + 0.25 - Math.abs(deep);
      if (by > 0 && side < GATE.half + 1) {
        const s = deep < 0 ? -1 : 1;
        p.x += GATE.nx * by * s;
        p.z += GATE.nz * by * s;
      }
    }
  }

  private solid(p: { x: number; z: number }, r: number) {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    const list = this.grid.get(k);
    if (!list) return;
    for (let iter = 0; iter < 2; iter++) {
      for (const s of list) {
        if (s.kind === 'circle') {
          pushFromPoint(p, s.x, s.z, s.r + r);
        } else if (s.kind === 'segment') {
          const dx = s.bx - s.ax;
          const dz = s.bz - s.az;
          const len2 = dx * dx + dz * dz || 1;
          let t = ((p.x - s.ax) * dx + (p.z - s.az) * dz) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          pushFromPoint(p, s.ax + dx * t, s.az + dz * t, s.r + r);
        } else {
          // Into box space (rotation.y turns +x towards -z).
          const lx = (p.x - s.x) * s.cos - (p.z - s.z) * s.sin;
          const lz = (p.x - s.x) * s.sin + (p.z - s.z) * s.cos;
          const cx = Math.max(-s.hw, Math.min(s.hw, lx));
          const cz = Math.max(-s.hd, Math.min(s.hd, lz));
          const wx = s.x + cx * s.cos + cz * s.sin;
          const wz = s.z - cx * s.sin + cz * s.cos;
          if (cx === lx && cz === lz) {
            // Centre inside the box: push out through the nearest side.
            const ox = s.hw - Math.abs(lx);
            const oz = s.hd - Math.abs(lz);
            const nlx = ox < oz ? Math.sign(lx) * (s.hw + r) : lx;
            const nlz = ox < oz ? lz : Math.sign(lz) * (s.hd + r);
            p.x = s.x + nlx * s.cos + nlz * s.sin;
            p.z = s.z - nlx * s.sin + nlz * s.cos;
          } else {
            pushFromPoint(p, wx, wz, r);
          }
        }
      }
    }
  }
}

function pushFromPoint(p: { x: number; z: number }, x: number, z: number, minDist: number) {
  const dx = p.x - x;
  const dz = p.z - z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= minDist * minDist) return;
  const d = Math.sqrt(d2) || 1e-4;
  p.x = x + (dx / d) * minDist;
  p.z = z + (dz / d) * minDist;
}

export const colliders = new Colliders();

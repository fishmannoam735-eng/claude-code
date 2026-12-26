import * as THREE from 'three';
import { heightAt, normalAt } from './terrain';
import { colliders } from './collision';
import { mulberry32 } from './noise';
import { ARENA, GATE, ROAD, roadAt, roadEdge } from './route';
import { smokePuff, softDot } from './textures';
import { buildSword } from './sword';
import type { QualitySettings } from './quality';
import { chain, treeGeometry, type Mats } from './props';
import { brazierGeometry, columnGeometry, flagGeometries, graveGeometry, Masonry, rubbleGeometry, skyline, type Arch } from './ruins';
import { scanGeo, scanMat, scanMesh, scanSize, type Scan } from './scans';

// What stands along the road (route.ts): rock and ruins on its banks, the
// ruined yard, graves and wreckage, braziers to show the way, the bonfires, the gate and its fog, and the ring
// of columns round the boss's court.

/** A place to rest. `lit` ones are where he rises again. */
export interface Bonfire {
  readonly name: string;
  readonly pos: THREE.Vector3;
  /** Which way he faces when he rises here. */
  readonly facing: number;
  lit: boolean;
  /** Not there yet (the last one, until the boss is dead). */
  hidden: boolean;
}

export const BONFIRES: Bonfire[] = [
  { name: 'The Broken Ledge', pos: new THREE.Vector3(-6.5, 0, 3.2), facing: -1.5, lit: true, hidden: false },
  { name: 'Cathedral Hollow', pos: new THREE.Vector3(-74.6, 0, -79.5), facing: Math.PI * 1.08, lit: false, hidden: false },
  { name: 'Court of Cinders', pos: new THREE.Vector3(ARENA.x - 1, 0, ARENA.z - 5), facing: Math.PI, lit: false, hidden: true },
];

/** Walls and columns that stand in the way, and the braziers: [x, z, turn, length] and [x, z]. */
const WALLS: [number, number, number, number][] = [
  [-42, -2.5, 0.5, 3],
  [-52.5, -6, 1.9, 3],
  [-44.5, -14, -0.35, 2],
  [-53.4, -30.5, 0.2, 2],
  [-57, -44.5, 0.9, 3],
  [-66.5, -50, 1.35, 2],
  [-63.8, -62, 0.15, 2],
];
const COLUMNS: [number, number, number][] = [
  [-39.5, -8.5, 3.4],
  [-48.5, 0.4, 5.2],
  [-55, -13.4, 2.2],
  [-54.2, -51.5, 4.4],
  [-68.2, -43, 3],
];
const BRAZIERS: [number, number][] = [
  [-15.2, 1.6],
  [-28.5, 9.4],
  [-41.5, 3.4],
  [-51.5, -18.6],
  [-62.4, -33],
  [-52.8, -46.5],
  [-70.6, -58.8],
  [-81.6, -86.2],
];

/**
 * The great ruins on the banks: a point of the road, which side of it (-1 is
 * the left on the way to the gate), metres out, length, height, where they
 * stand highest (-1..1), and their openings.
 */
const RUINS: [number, number, number, number, number, number, number, Arch[]][] = [
  [-29, 5, -1, 4.2, 10, 5.2, 0.5, [{ x: -1.4, half: 1.05, spring: 1.9, rise: 1.7 }]],
  [-41, -1, -1, 4.2, 14, 10.8, 0.15, [{ x: 0.6, half: 2, spring: 3.7, rise: 3 }]],
  [-51, -13, -1, 4.6, 14, 9, -0.4, [{ x: -3.6, half: 1.25, spring: 2.6, rise: 2 }, { x: 0.4, half: 1.25, spring: 2.6, rise: 2 }]],
  [-57, -28, -1, 4.6, 9, 6.6, 0.3, [{ x: 0.5, half: 1.3, spring: 2.6, rise: 2.1 }]],
  [-56, -24, 1, 6, 10, 5.6, -0.4, [{ x: -1.8, half: 1.1, spring: 2, rise: 1.8 }]],
  [-61, -47, 1, 5, 13, 7.4, 0.2, [{ x: -2.6, half: 1.2, spring: 2.8, rise: 2 }, { x: 1.4, half: 1.2, spring: 2.8, rise: 2 }]],
  [-63, -57, -1, 4.6, 10, 6, 0.6, [{ x: 1.2, half: 1.2, spring: 2.3, rise: 1.9 }]],
  [-72, -77, 1, 4.6, 11, 7, -0.3, [{ x: -1.6, half: 1.5, spring: 2.8, rise: 2.4 }]],
];
/** Hung from the ruins to the ground before them: which ruin, where along it, how high, how far out, the size of its links. */
const HANGING: [number, number, number, number, number][] = [
  [1, -4.4, 6.4, 5, 1.5],
  [1, 3.9, 6, 5.4, 1.4],
  [2, -5.6, 5, 5, 1.4],
  [5, 3.6, 5.2, 5.5, 1.5],
  [7, 1.6, 5, 5, 1.4],
];
/** Scanned things set down one by one: what, x, z, turn, size, lean about x and z, sink, and how wide it stands in the way. */
const THINGS: [Scan, number, number, number, number, number, number, number, number][] = [
  // The ledge.
  ['barrel', 9.4, 6.2, 0.4, 1.15, 0, 0, 0.03, 0.5],
  ['barrel', 10.3, 7.1, 1.9, 1.15, 0, 0, 0.03, 0.5],
  ['staves', 8.2, 7.4, 2.2, 1.15, 0, 0, 0.04, 0],
  ['shield', -8.6, -8.2, 2.7, 1, -0.32, 0.12, 0.12, 0],
  ['branchA', -9.6, 9.4, 0.7, 1.6, 0, 0, 0.05, 0],
  ['trunk', 11.4, -2.6, 1.2, 1.15, 0, 0, 0.12, 0],
  // The way down, and the yard.
  ['trunk', -26.5, 0.9, 0.35, 0.95, 0, 0, 0.12, 0],
  ['branchC', -24.6, 2, 1.3, 1.5, 0, 0, 0.04, 0],
  ['barrel', -44.8, -5.3, 0.3, 1.15, 0, 0, 0.03, 0.5],
  ['barrel', -45.6, -4.4, 2.6, 1.15, 0, 0, 0.03, 0.5],
  ['barrel', -44.3, -4, 1.1, 1.15, Math.PI / 2, 0, -0.42, 0.55],
  ['lid', -46.4, -5.6, 0.8, 1.15, 0, 0, 0.03, 0],
  ['hoop', -43.6, -5.6, 2.1, 1.15, 0, 0, 0.03, 0],
  ['plankA', -45.4, -6.3, 0.2, 1.4, 0, 0, 0.02, 0],
  ['plankA', -46.2, -3.4, 1.5, 1.4, 0, 0, 0.02, 0],
  ['shield', -37.2, -11.9, 0.7, 1, -0.28, -0.2, 0.15, 0],
  ['shield', -53.6, -15, 2.1, 1, -1.45, 0, -0.06, 0],
  ['branchA', -35.6, -4.4, 2.4, 1.7, 0, 0, 0.05, 0],
  ['plankB', -39.4, 5, 0.5, 1.5, 0, 0, 0.02, 0],
  ['plankA', -40.4, 4.6, 2, 1.5, 0, 0, 0.02, 0],
  ['branchB', -49.8, -18.2, 0.3, 1.8, 0, 0, 0.03, 0],
  // The ravine.
  ['trunk', -65.6, -39.4, 1.7, 1.2, 0, 0, 0.14, 0.55],
  ['branchA', -64.2, -41.4, 0.2, 1.8, 0, 0, 0.05, 0],
  ['branchC', -57.6, -52.6, 1.1, 1.8, 0, 0, 0.05, 0],
  ['barrel', -55.4, -42.4, 0.9, 1.15, 0, 0, 0.03, 0.5],
  ['staves', -56.6, -42.9, 0.4, 1.15, 0, 0, 0.04, 0],
  ['plankB', -56, -41.5, 1.4, 1.6, 0, 0, 0.02, 0],
  ['shield', -66.9, -44.6, 1.4, 1, -0.35, 0.1, 0.12, 0],
  // The hollow by the gate.
  ['door', -64.9, -60.9, 0.15, 1.05, -0.22, 0, 0.05, 0],
  ['door', -80.2, -84.4, 1.1, 1.05, -1.52, 0, -0.17, 0],
  ['barrel', -79.2, -77, 0.5, 1.15, 0, 0, 0.03, 0.5],
  ['hoop', -78.1, -76.4, 1.7, 1.15, 0, 0, 0.03, 0],
  ['branchB', -69.6, -82.4, 0.8, 1.9, 0, 0, 0.03, 0],
  ['shield', -66.2, -76.2, 0.2, 1, -0.3, 0.15, 0.15, 0],
  // The court.
  ['branchC', -71.5, -113, 0.5, 1.9, 0, 0, 0.05, 0],
  ['shield', -92.8, -103, 1.8, 1, -1.45, 0, -0.06, 0],
];

export interface Site {
  root: THREE.Group;
  update(dt: number, time: number, hero: THREE.Vector3): void;
  /** 1 the fog stands in the gate, 0 it is gone. */
  fog: number;
  /** Where embers were dropped, if anywhere. */
  drop(at: THREE.Vector3 | null): void;
  /** A burst of flame at a bonfire just lit. */
  flare(b: Bonfire): void;
  /** The nearest thing burning: how far (metres), and where. */
  nearFire: { d: number; p: THREE.Vector3 };
}

const R = (r: () => number, a: number, b: number) => a + (b - a) * r();

/** The still things: goes into the world's props before they are merged. */
export function dressRoad(m: Mats, root: THREE.Group, q: QualitySettings) {
  const r = mulberry32(41);
  const shadows = (o: THREE.Object3D) => {
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true;
    });
    return o;
  };
  const at = (o: THREE.Object3D, x: number, z: number, sink = 0.2) => {
    o.position.set(x, heightAt(x, z) - sink, z);
    root.add(shadows(o));
    return o;
  };

  const fine = q.tier !== 'low';
  const d = new THREE.Object3D();
  const tint = new THREE.Color();
  const laid = (g: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cast: boolean, shade?: () => number) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((mm, k) => {
      inst.setMatrixAt(k, mm);
      const v = shade?.() ?? R(r, 0.8, 1.15);
      inst.setColorAt(k, tint.setRGB(v, v * R(r, 0.96, 1), v * R(r, 0.92, 1)));
    });
    inst.castShadow = cast;
    inst.receiveShadow = true;
    root.add(inst);
  };
  /** Leave the view from the ledge open to the north, and the gate clear. */
  const clear = (x: number, z: number, room = 6.5) => (z < 0 && x > -13) || Math.hypot(x - GATE.x, z - GATE.z) < room;

  // Scanned rock faces set into the banks where they are high.
  const faces: Record<'bank' | 'cliff', THREE.Matrix4[]> = { bank: [], cliff: [] };
  const faced: { x: number; z: number; r: number }[] = [];
  for (const [n, e] of roadEdge(6.6, 0).entries()) {
    const { bank, y } = roadAt(e.x + e.nx * 2, e.z + e.nz * 2);
    if (bank < 3 || clear(e.x, e.z, 11) || r() < 0.12) continue;
    const kind = n % 3 === 1 ? 'cliff' : 'bank';
    const [w, h, deep] = scanSize(kind);
    const k = ((bank * R(r, 0.95, 1.2)) / h) * (kind === 'cliff' ? 1.05 : 0.9);
    const out = (deep * k) / 2 - 0.1;
    const x = e.x + e.nx * out;
    const z = e.z + e.nz * out;
    d.position.set(x, y - 0.45, z);
    d.rotation.set(0, Math.atan2(-e.nx, -e.nz) + R(r, -0.14, 0.14), 0);
    d.scale.set(k * R(r, 0.95, 1.12), k, k);
    d.updateMatrix();
    faces[kind].push(d.matrix.clone());
    faced.push({ x: e.x, z: e.z, r: w * k * 0.36 });
  }
  laid(scanGeo('bank'), scanMat, faces.bank, fine);
  laid(scanGeo('cliff'), scanMat, faces.cliff, fine);

  // Loose rocks along the foot of the banks, and up them.
  const kinds: Scan[] = !fine ? ['flat', 'block'] : ['jagged', 'block', 'flat', 'pile', 'jagged', 'flat'];
  const rocks = new Map<string, THREE.Matrix4[]>();
  for (const e of roadEdge(2.5, 0.9)) {
    if (clear(e.x, e.z)) continue;
    const behind = faced.some((f) => Math.hypot(f.x - e.x, f.z - e.z) < f.r);
    const rows = fine && roadAt(e.x, e.z).bank > 2 ? 2 : 1;
    for (let k = 0; k < rows; k++) {
      if (r() < (behind ? (k ? 0.75 : 0.45) : 0.12)) continue;
      const out = (behind ? -0.5 : 0) + k * 2.4 + R(r, 0, 0.8);
      const x = e.x + e.nx * out + R(r, -0.6, 0.6);
      const z = e.z + e.nz * out + R(r, -0.6, 0.6);
      const kind = kinds[Math.floor(r() * kinds.length)];
      const size = R(r, 1.1, 2.2) * (k ? 1.35 : behind ? 0.6 : 1);
      const s = size / Math.max(...scanSize(kind));
      const lean = kind === 'pile' ? 0.12 : 0.35;
      d.position.set(x, heightAt(x, z) - size * 0.12, z);
      d.rotation.set(R(r, -lean, lean), R(r, 0, 6.3), R(r, -lean, lean));
      d.scale.set(s * R(r, 0.9, 1.15), s * R(r, 0.9, 1.3), s * R(r, 0.9, 1.15));
      d.updateMatrix();
      const key = kind + (k || q.tier !== 'high' ? '1' : '0');
      rocks.set(key, [...(rocks.get(key) ?? []), d.matrix.clone()]);
    }
  }
  for (const [key, list] of rocks) laid(scanGeo(key.slice(0, -1) as Scan, key.endsWith('1')), scanMat, list, fine);

  // The great ruins, and what fell from them.
  const fallen: THREE.Matrix4[] = [];
  const spill = (x: number, z: number, n: number, wide: number) => {
    for (let i = 0; i < n; i++) {
      const fx = x + R(r, -wide, wide);
      const fz = z + R(r, -wide, wide);
      const k = R(r, 0.35, 0.95);
      // Big ones not where he walks.
      const small = roadAt(fx, fz).d < -0.9 ? Math.min(k, 0.4) : k;
      d.position.set(fx, heightAt(fx, fz) + small * 0.13, fz);
      d.rotation.set(R(r, -0.35, 0.35), R(r, 0, 6.3), R(r, -0.35, 0.35));
      d.scale.set(small * R(r, 0.8, 1.3), small * R(r, 0.8, 1.2), small);
      d.updateMatrix();
      fallen.push(d.matrix.clone());
    }
  };
  const stand: { x: number; z: number; y: number; rot: number }[] = [];
  for (const [px, pz, side, out, len, high, peak, arches] of RUINS) {
    let k = 0;
    ROAD.forEach((p, i) => {
      if (Math.hypot(p.x - px, p.z - pz) < Math.hypot(ROAD[k].x - px, ROAD[k].z - pz)) k = i;
    });
    const a = ROAD[Math.max(0, k - 1)];
    const b = ROAD[Math.min(ROAD.length - 1, k + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = (-(b.z - a.z) / l) * side;
    const nz = ((b.x - a.x) / l) * side;
    // Out from the edge as it really is there, bends and all.
    let away = ROAD[k].w;
    while (roadAt(ROAD[k].x + nx * away, ROAD[k].z + nz * away).d < out && away < 40) away += 0.25;
    const x = ROAD[k].x + nx * away;
    const z = ROAD[k].z + nz * away;
    const rot = Math.atan2(-nx, -nz);
    // On the ground at its middle; where that falls away, its footing goes down with it.
    let y = 0;
    for (let u = -len / 2; u <= len / 2; u += len / 6) y += heightAt(x + Math.cos(rot) * u, z - Math.sin(rot) * u) / 7;
    const m1 = new Masonry(r, fine);
    m1.wall(len, 1.05, skyline(r, len, high, 1.4, peak), arches, 0.95, 0.46);
    for (let u = -len / 2 + 0.7; u < len / 2; u += 1.3) for (let v = 1; v < 5; v++) m1.stone(u + (v % 2) * 0.3, 0.25 - v * 0.5, 0, 1.31, 0.52, 1.15, 0.7);
    const wall = new THREE.Mesh(m1.build(), m.hewn);
    wall.position.set(x, y - 0.35, z);
    wall.rotation.y = rot;
    root.add(shadows(wall));
    stand.push({ x, z, y: y - 0.35, rot });
    spill(x - nx * 2.6, z - nz * 2.6, 12, 3.6);
    spill(x - nx * 5, z - nz * 5, 5, 3);
  }
  for (const [n, u, h, out, k] of HANGING) {
    const w = stand[n];
    const to = (along: number, off: number) => [w.x + Math.cos(w.rot) * along + Math.sin(w.rot) * off, w.z - Math.sin(w.rot) * along + Math.cos(w.rot) * off];
    const [ax, az] = to(u, 0.62);
    const [bx, bz] = to(u + R(r, -1.5, 1.5), out);
    const link = chain(m, new THREE.Vector3(ax, w.y + h, az).divideScalar(k), new THREE.Vector3(bx, heightAt(bx, bz) + 0.05, bz).divideScalar(k), 0.5, q);
    link.scale.setScalar(k);
    root.add(link);
    // Its end lies along the ground.
    const [cx, cz] = to(u + R(r, -3, 3), out + 2.2);
    const tail = chain(m, new THREE.Vector3(bx, heightAt(bx, bz) + 0.05, bz).divideScalar(k), new THREE.Vector3(cx, heightAt(cx, cz) + 0.05, cz).divideScalar(k), 0, q);
    tail.scale.setScalar(k);
    root.add(tail);
  }

  // Low broken walls on the road itself.
  for (const [x, z, rot, n] of WALLS) {
    const len = n * 2.2;
    const m1 = new Masonry(r, fine);
    const top = skyline(r, len, R(r, 2.4, 3.6), 0.7, R(r, -0.8, 0.8));
    m1.wall(len, 0.9, top, [], 0.95, 0.4);
    colliders.screen(x, z, len / 2, 0.5, rot, (u) => heightAt(x, z) - 0.3 + top(u));
    const g = new THREE.Mesh(m1.build(), m.hewn);
    g.rotation.y = rot;
    at(g, x, z, 0.3);
    colliders.box(x, z, n * 1.1, 0.5, rot);
    spill(x, z, 7, 2);
  }
  const column = (x: number, z: number, h: number) => {
    const g = new THREE.Mesh(columnGeometry(r, h, h > 6, fine), m.hewn);
    g.rotation.y = R(r, 0, 1);
    at(g, x, z);
    colliders.circle(x, z, 0.9);
    if (h < 5) spill(x, z, 3, 1.7);
  };
  for (const [x, z, h] of COLUMNS) column(x, z, h);

  spill(-41.5, 5.2, 9, 2.2);
  spill(-44.5, 2.4, 8, 2);

  // Graves by the way.
  for (const [cx, cz, n] of [[-37.5, -13.5, 6], [-31, 0.6, 3], [-66.5, -78.5, 5], [-39.6, 6.6, 2]] as const)
    for (let i = 0; i < n; i++) {
      const g = new THREE.Mesh(graveGeometry(r, Math.floor(r() * 4), fine), m.hewn);
      g.rotation.set(R(r, -0.24, 0.16), R(r, -0.5, 0.5), R(r, -0.18, 0.18));
      g.scale.setScalar(R(r, 1, 1.2));
      const x = cx + ((i % 3) - 1) * 1.5 + R(r, -0.2, 0.2);
      const z = cz + Math.floor(i / 3) * 1.9;
      at(g, x, z, 0.1);
      colliders.circle(x, z, 0.35);
    }
  const tree = new THREE.Mesh(treeGeometry(51), m.bark);
  at(tree, -70.5, -84.8);
  tree.scale.setScalar(1.3);
  colliders.circle(-70.5, -84.8, 0.6);

  // Dead wood, barrels, shields, doors.
  for (const [what, x, z, turn, k, lx, lz, sink, wide] of THINGS) {
    const o = scanMesh(what);
    o.rotation.set(lx, turn, lz, 'YXZ');
    o.scale.setScalar(k);
    at(o, x, z, sink);
    if (wide) colliders.circle(x, z, wide);
  }

  // The court: broken columns in a ring, taller towards the cathedral.
  const ring = 11;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2 + 0.28;
    const x = ARENA.x + Math.cos(a) * (ARENA.r - 1.5);
    const z = ARENA.z + Math.sin(a) * (ARENA.r - 1.5);
    if (Math.hypot(x - GATE.x, z - GATE.z) < 5.5) continue;
    column(x, z, i % 3 === 1 ? R(r, 1.2, 2.4) : R(r, 4.5, 7.5));
  }
  // At its head, facing whoever comes in, the crowned one in chains.
  {
    const x = ARENA.x + GATE.nx * 12.6;
    const z = ARENA.z + GATE.nz * 12.6;
    const rot = Math.atan2(-GATE.nx, -GATE.nz);
    const m1 = new Masonry(r, fine);
    for (const [w, h, y] of [[4.2, 0.5, 0.05], [3.6, 0.5, 0.5]] as const)
      for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) m1.stone(((i - 1) * w) / 3, y + h / 2, ((k - 1) * w) / 3, w / 3 + 0.01, h, w / 3 + 0.01, R(r, 0.6, 0.9));
    const plinth = new THREE.Mesh(m1.build(), m.hewn);
    plinth.rotation.y = rot;
    at(plinth, x, z, 0.1);
    const queen = scanMesh('statue');
    queen.rotation.y = rot;
    queen.scale.setScalar(2.3);
    at(queen, x, z, -0.88);
    colliders.box(x, z, 2.1, 2.1, rot);
  }

  // Paving: whole in the court, and what is left of it along the road.
  const flags = flagGeometries(r, fine);
  const pave: THREE.Matrix4[][] = flags.map(() => []);
  const up = new THREE.Vector3();
  const flag = (x: number, z: number, turn: number, k: number, proud: number) => {
    d.position.set(x, heightAt(x, z) + proud, z);
    d.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, normalAt(x, z, up));
    d.rotateY(turn);
    d.rotateX(R(r, -0.025, 0.025));
    d.scale.set(k * R(r, 0.85, 1.25), 1, k * R(r, 0.75, 1.05));
    d.updateMatrix();
    pave[Math.floor(r() * flags.length)].push(d.matrix.clone());
  };
  for (let ringR = 1.2; ringR < ARENA.r - 2.5; ringR += 1.02)
    for (let a = 0; a < Math.PI * 2; a += 1.12 / ringR) {
      if (r() < 0.1 + ringR * 0.025) continue;
      flag(ARENA.x + Math.cos(a) * ringR, ARENA.z + Math.sin(a) * ringR, r() * 6.3, 1.1, -0.015);
    }
  ROAD.forEach((p, i) => {
    if (p.x > -11 || Math.hypot(p.x - ARENA.x, p.z - ARENA.z) < ARENA.r) return;
    const b = ROAD[Math.min(ROAD.length - 1, i + 1)];
    const a = ROAD[i - 1] ?? p;
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // Patches of it survive.
    const left = 0.42 + 0.4 * Math.sin(p.s * 0.21) + 0.15 * Math.sin(p.s * 0.57 + 1);
    for (let v = -2.8; v <= 2.8; v += 0.95) {
      if (r() > left * (1 - Math.abs(v) * 0.15)) continue;
      const u = R(r, -0.25, 0.25);
      flag(p.x + (-(b.z - a.z) / l) * v + ((b.x - a.x) / l) * u, p.z + ((b.x - a.x) / l) * v + ((b.z - a.z) / l) * u, r() * 6.3, R(r, 0.7, 1.05), -0.045);
    }
  });
  flags.forEach((g, i) => laid(g, m.hewn, pave[i], false, () => R(r, 0.36, 0.62)));

  // The gate: a wall across the way from bank to bank, with one great arch.
  {
    const m1 = new Masonry(r, fine);
    const half = GATE.half - 0.15;
    const len = (half + 6) * 2;
    const steps = skyline(r, len, 0.9, 0, 0);
    m1.wall(len, 1.5, (x) => (Math.abs(x) < half + 1.6 ? 9.3 - Math.abs(x) * 0.12 : 6.8 - (Math.abs(x) - half) * 0.25) + steps(x) * 0.8, [{ x: 0, half, spring: 3, rise: 4.5 }], 1, 0.5);
    // Piers either side of it.
    for (const s of [-1, 1])
      for (let y = 0; y < 8.6; ) {
        const h = R(r, 0.45, 0.6);
        m1.stone(s * (half + 1.15), y + h / 2, 0, 1.2, h + 0.01, y < 1 ? 2.7 : 2.3, R(r, 0.65, 1), 0, 1.3);
        y += h;
      }
    const g = new THREE.Mesh(m1.build(), m.hewn);
    g.rotation.y = Math.atan2(GATE.nx, GATE.nz);
    at(g, GATE.x, GATE.z, 0.3);
    spill(GATE.x + 6, GATE.z + 4, 8, 2);
  }
  laid(rubbleGeometry(r, fine), m.hewn, fallen, fine, () => R(r, 0.55, 1));

  // Braziers: an iron bowl of coals.
  const bowl = brazierGeometry(fine);
  const coals = new THREE.MeshStandardMaterial({ color: 0x1a1210, emissive: 0xff4a10, emissiveIntensity: 1.6, roughness: 1 });
  for (const [x, z] of BRAZIERS) {
    const b = new THREE.Group();
    b.add(new THREE.Mesh(bowl.clone(), m.iron));
    for (let k = 0; k < 7; k++) {
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry(R(r, 0.08, 0.13), 0), k % 3 ? m.iron : coals);
      const a = k * 2.4;
      c.position.set(Math.cos(a) * 0.05 * k, 1.17 + r() * 0.05, Math.sin(a) * 0.05 * k);
      b.add(c);
    }
    at(b, x, z, 0.02);
    colliders.circle(x, z, 0.45);
  }

  // Bonfires: a heap of ash and bone.
  for (const f of BONFIRES) {
    f.pos.y = heightAt(f.pos.x, f.pos.z);
    if (f.hidden) continue;
    at(heap(m, r), f.pos.x, f.pos.z, 0.05);
    colliders.circle(f.pos.x, f.pos.z, 0.55);
  }
}

function heap(m: Mats, r: () => number) {
  const g = new THREE.Group();
  const ash = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.rock);
  ash.scale.y = 0.3;
  g.add(ash);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + r();
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.022, R(r, 0.35, 0.7), 5), m.rock);
    bone.position.set(Math.cos(a) * R(r, 0.3, 0.75), R(r, 0.12, 0.25), Math.sin(a) * R(r, 0.3, 0.75));
    bone.rotation.set(R(r, 1, 2), a, R(r, -0.6, 0.6));
    g.add(bone);
  }
  return g;
}

// ---------------------------------------------------------------- what moves

/** Flames: cards that turn to the camera, one draw for all of them. */
function flames(count: number) {
  const card = new THREE.PlaneGeometry(1, 1);
  card.translate(0, 0.5, 0);
  const time = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed; varying float vFade;
      void main() {
        vUv = uv;
        vec3 at = instanceMatrix[3].xyz;
        float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz);
        vSeed = at.x * 3.7 + at.z * 1.3;
        vec3 to = cameraPosition - at; to.y = 0.0; to = normalize(to + vec3(1e-4));
        vec3 side = vec3(to.z, 0.0, -to.x);
        vec3 p = at + side * position.x * w + vec3(0.0, position.y * h, 0.0);
        vFade = exp(-distance(cameraPosition, at) * 0.012);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vFade;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
      void main() {
        vec2 u = vUv; float t = uTime * 1.7 + vSeed;
        float turb = n(vec2(u.x * 4.0 + vSeed, u.y * 3.0 - t * 1.6)) * 0.6 + n(vec2(u.x * 9.0, u.y * 6.0 - t * 2.9)) * 0.4;
        float x = (u.x - 0.5) * 2.0 + (turb - 0.5) * 0.9 * u.y;
        float shape = 1.0 - abs(x) / (0.62 * pow(1.0 - u.y, 0.7) * (0.45 + min(u.y * 4.0, 0.55)) + 1e-3);
        float a = smoothstep(0.0, 0.55, shape - turb * 0.55 * u.y) * smoothstep(0.0, 0.06, u.y);
        vec3 c = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.72, 0.3), smoothstep(0.25, 0.9, shape * (1.15 - u.y)));
        gl_FragColor = vec4(c * a * 1.5 * vFade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(card, mat, count);
  mesh.frustumCulled = false;
  return { mesh, time };
}

/** The parts of the site that change as he plays. */
export function buildSite(q: QualitySettings, m: Mats): Site {
  const root = new THREE.Group();
  const total = BRAZIERS.length + BONFIRES.length * 2;
  const fire = flames(total);
  root.add(fire.mesh);
  const M = new THREE.Matrix4();
  const setFlame = (i: number, x: number, y: number, z: number, w: number, h: number) => {
    M.makeScale(w, h, w).setPosition(x, y, z);
    fire.mesh.setMatrixAt(i, M);
    fire.mesh.instanceMatrix.needsUpdate = true;
  };
  BRAZIERS.forEach(([x, z], i) => setFlame(i, x, heightAt(x, z) + 1.16, z, 0.95, 1.15));

  // A few lights, always at the fires nearest him: one for each would be too much for a phone.
  const lamps = Array.from({ length: q.fireLights }, () => {
    const l = new THREE.PointLight(0xff9c50, 0, 17, 1.55);
    root.add(l);
    return { l, at: '' };
  });

  // A glow at each fire, seen from far off.
  const glowMap = softDot(64);
  const glow = (color: number, size: number, opacity: number) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity }));
    s.scale.setScalar(size);
    root.add(s);
    return s;
  };
  for (const [x, z] of BRAZIERS) glow(0xe0661a, 2.8, 0.3).position.set(x, heightAt(x, z) + 1.6, z);
  const fires = BONFIRES.map((f, i) => {
    const s = glow(0xea701c, 4.4, 0.38);
    s.position.copy(f.pos).y += 0.7;
    // The sword in the ashes.
    const sword = buildSword(Math.min(q.textureSize, 256));
    sword.rotation.set(Math.PI + 0.1, 0.5, 0.07);
    sword.position.copy(f.pos).y += 0.98;
    sword.scale.setScalar(1.15);
    root.add(sword);
    let pile: THREE.Object3D | null = null;
    if (f.hidden) {
      pile = heap(m, mulberry32(9));
      pile.position.copy(f.pos);
      root.add(pile);
    }
    return { f, i: BRAZIERS.length + i * 2, s, sword, pile, size: f.lit ? 1 : 0, flare: 0 };
  });

  // The fog in the gate.
  const fogMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOn: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uOn; varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
      void main() {
        vec2 p = vUv * vec2(3.0, 2.4);
        float a = n(p + vec2(uTime * 0.13, -uTime * 0.32));
        float b = n(p * 2.3 + vec2(-uTime * 0.21, -uTime * 0.5) + a * 1.4);
        float v = a * 0.55 + b * 0.45;
        float k = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
        vec3 c = mix(vec3(0.13, 0.13, 0.135), vec3(0.5, 0.45, 0.38), smoothstep(0.25, 0.85, v));
        gl_FragColor = vec4(c * 0.85, clamp((0.5 + v * 0.55) * k * uOn - (1.0 - uOn) * (1.0 - v), 0.0, 0.94));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(GATE.half * 2 + 0.4, 8.2), fogMat);
  veil.position.set(GATE.x, heightAt(GATE.x, GATE.z) + 3.9, GATE.z);
  veil.rotation.y = Math.atan2(GATE.nx, GATE.nz);
  veil.renderOrder = 2;
  root.add(veil);

  // Dropped embers: a slow curl of light over the spot.
  const lost = glow(0xffa04a, 1.1, 0.9);
  const wisp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokePuff(64), color: 0xff7a2a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.35 }));
  root.add(wisp);
  lost.visible = wisp.visible = false;

  // Sparks over the bonfires.
  const N = 26;
  const sparkPos = new Float32Array(N * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ map: softDot(32), color: 0xffa050, size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false;
  root.add(sparks);

  const site: Site = {
    root,
    fog: 1,
    nearFire: { d: 99, p: new THREE.Vector3() },
    drop(at) {
      lost.visible = wisp.visible = !!at;
      if (at) {
        lost.position.copy(at).y += 0.55;
        wisp.position.copy(at).y += 0.8;
      }
    },
    flare(b) {
      const f = fires.find((x) => x.f === b);
      if (f) f.flare = 1;
    },
    update(dt, time, hero) {
      fire.time.value = time;
      fogMat.uniforms.uTime.value = time;
      fogMat.uniforms.uOn.value += (site.fog - fogMat.uniforms.uOn.value) * Math.min(1, dt * 1.4);
      veil.visible = fogMat.uniforms.uOn.value > 0.02;
      const lit: { x: number; y: number; z: number; k: number; d: number }[] = [];
      for (const [x, z] of BRAZIERS) {
        const d = Math.hypot(x - hero.x, z - hero.z);
        if (d < 34) lit.push({ x, y: heightAt(x, z) + 1.9, z, k: 13, d });
      }
      let burning: (typeof fires)[number] | null = null;
      let best = 24;
      for (const f of fires) {
        f.flare = Math.max(0, f.flare - dt * 0.8);
        f.size += ((f.f.lit ? 1 : 0) - f.size) * Math.min(1, dt * 3);
        const shown = !f.f.hidden;
        f.sword.visible = f.s.visible = shown;
        if (f.pile) f.pile.visible = shown;
        const s = shown ? (0.16 + 0.84 * f.size) * (1 + f.flare * 1.3) : 0;
        const { x, y, z } = f.f.pos;
        setFlame(f.i, x, y + 0.12, z, 1.25 * s + 1e-4, 1.45 * s + 1e-4);
        setFlame(f.i + 1, x + 0.16, y + 0.1, z + 0.1, 0.8 * s + 1e-4, 1.0 * s + 1e-4);
        f.s.material.opacity = 0.08 + 0.36 * f.size + f.flare * 0.4;
        if (!shown || !f.f.lit) continue;
        const d = Math.hypot(x - hero.x, z - hero.z) * 0.7;
        if (d < best) {
          best = d;
          burning = f;
        }
        lit.push({ x, y: y + 1.1, z, k: 20 + f.flare * 30, d });
      }
      lit.sort((a, b) => a.d - b.d);
      const near = lit[0];
      site.nearFire.d = near ? Math.hypot(near.x - hero.x, near.z - hero.z) : 99;
      if (near) site.nearFire.p.set(near.x, near.y, near.z);
      const wanted = lit.slice(0, lamps.length).filter((f) => f.d < 34);
      const key = (f: { x: number; z: number }) => `${f.x},${f.z}`;
      lamps.forEach(({ l, at }, i) => {
        const mine = wanted.find((f) => key(f) === at);
        if (mine) {
          const flick = 0.86 + 0.09 * Math.sin(time * 11 + i * 2) + 0.06 * Math.sin(time * 23.7 + i);
          l.intensity += (mine.k * flick - l.intensity) * Math.min(1, dt * 7);
          return;
        }
        // Out at one fire before it comes up at the next.
        l.intensity *= Math.exp(-dt * 9);
        if (l.intensity > 0.3) return;
        const free = wanted.find((f) => !lamps.some((o) => o.at === key(f)));
        lamps[i].at = free ? key(free) : '';
        if (free) l.position.set(free.x, free.y, free.z);
      });
      sparks.visible = !!burning;
      if (burning) {
        const p = burning.f.pos;
        for (let i = 0; i < N; i++) {
          const t = (time * (0.28 + (i % 5) * 0.05) + i * 0.377) % 1;
          sparkPos[i * 3] = p.x + Math.sin(i * 7.1 + t * 5) * 0.22 * (0.4 + t * 1.6);
          sparkPos[i * 3 + 1] = p.y + 0.4 + t * 2.4;
          sparkPos[i * 3 + 2] = p.z + Math.cos(i * 3.3 + t * 4) * 0.22 * (0.4 + t * 1.6);
        }
        sparkGeo.attributes.position.needsUpdate = true;
      }
      if (lost.visible) {
        lost.scale.setScalar(1 + 0.18 * Math.sin(time * 3));
        wisp.material.rotation = time * 0.7;
        wisp.scale.setScalar(1.5 + 0.2 * Math.sin(time * 2.1));
      }
    },
  };
  return site;
}

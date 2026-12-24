import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Noise2D, mulberry32, smoothstep } from './noise';
import { heightAt, ravineZ, ashiness, WALK_LIMIT, normalAt } from './terrain';
import { photoMaterial } from './photos';
import { columnGeometry, flagGeometries, graveGeometry, Masonry, skyline } from './ruins';
import { scanGeo, scanMat, scanSize, type Scan } from './scans';
import type { QualitySettings } from './quality';
import { colliders } from './collision';
import { roadAt } from './route';
import { dressRoad } from './site';

// The ruins, dead trees, chains and rocks. Repeated things are instanced so a
// phone draws hundreds of them in a handful of draw calls.

const rnd = mulberry32(7);
const R = (a: number, b: number) => a + (b - a) * rnd();
const pick = <T>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];

export interface Mats {
  stone: THREE.MeshStandardMaterial;
  stoneDark: THREE.MeshStandardMaterial;
  /** Stones laid one by one (ruins.ts): each has its own shade. */
  hewn: THREE.MeshStandardMaterial;
  /** Living rock: boulders, paving, spikes. */
  rock: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  rust: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
}

export function boxUV(geo: THREE.BufferGeometry, scale = 1) {
  // World-ish UVs so stone blocks keep the same size on any wall.
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let u: number;
    let v: number;
    if (ny > nx && ny > Math.abs(nor.getZ(i))) {
      u = x;
      v = z;
    } else if (nx > Math.abs(nor.getZ(i))) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = (u / 2.4) * scale;
    uv[i * 2 + 1] = (v / 2.4) * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

export function stoneBox(w: number, h: number, d: number) {
  return boxUV(new THREE.BoxGeometry(w, h, d));
}

/** A wall with a row of pointed (gothic) window openings. */
function gothicWall(width: number, height: number, depth: number, windows: number) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  s.lineTo(width / 2, 0);
  s.lineTo(width / 2, height);
  s.lineTo(-width / 2, height);
  s.closePath();
  const ww = (width / windows) * 0.45;
  for (let i = 0; i < windows; i++) {
    const cx = -width / 2 + (width / windows) * (i + 0.5);
    const bottom = height * 0.22;
    const top = height * 0.72;
    const hole = new THREE.Path();
    hole.moveTo(cx - ww / 2, bottom);
    hole.lineTo(cx + ww / 2, bottom);
    hole.lineTo(cx + ww / 2, top - ww * 0.6);
    hole.quadraticCurveTo(cx + ww / 2, top, cx, top + ww * 0.55);
    hole.quadraticCurveTo(cx - ww / 2, top, cx - ww / 2, top - ww * 0.6);
    hole.closePath();
    s.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return boxUV(g);
}

/** A bridge span: a slab on top of round arches. */
function archSpan(length: number, height: number, depth: number, arches: number) {
  const s = new THREE.Shape();
  s.moveTo(-length / 2, 0);
  const aw = length / arches;
  const pier = aw * 0.22;
  for (let i = 0; i < arches; i++) {
    const x0 = -length / 2 + i * aw + pier / 2;
    const x1 = x0 + aw - pier;
    const r = (x1 - x0) / 2;
    const spring = height - r - height * 0.14;
    s.lineTo(x0, 0);
    s.lineTo(x0, spring);
    s.absarc(x0 + r, spring, r, Math.PI, 0, true);
    s.lineTo(x1, 0);
  }
  s.lineTo(length / 2, 0);
  s.lineTo(length / 2, height);
  s.lineTo(-length / 2, height);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return boxUV(g);
}

function place(obj: THREE.Object3D, x: number, z: number, sink = 0.3) {
  obj.position.set(x, heightAt(x, z) - sink, z);
  return obj;
}

function shadowy<T extends THREE.Object3D>(o: T, cast = true): T {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = cast;
      c.receiveShadow = true;
    }
  });
  return o;
}

// ---------------------------------------------------------------- buildings

function cathedral(m: Mats): THREE.Group {
  const g = new THREE.Group();
  const nave = 34;
  const wallH = 16;
  for (const side of [-1, 1]) {
    // Long walls, one broken short.
    const len = side < 0 ? nave : nave * 0.6;
    const w = new THREE.Mesh(gothicWall(len, wallH, 1.6, side < 0 ? 5 : 3), m.stone);
    w.rotation.y = Math.PI / 2;
    w.position.set(side * 7, 0, side < 0 ? 0 : -nave * 0.2);
    g.add(w);
  }
  // Front facade with a great window and a tall tower.
  const front = new THREE.Mesh(gothicWall(15.6, wallH * 1.4, 2, 1), m.stone);
  front.position.set(0, 0, nave / 2);
  g.add(front);
  const tower = new THREE.Group();
  const levels = 4;
  for (let i = 0; i < levels; i++) {
    const s = 6.2 - i * 0.9;
    const seg = new THREE.Mesh(stoneBox(s, 9, s), i % 2 ? m.stone : m.stoneDark);
    seg.position.y = 4.5 + i * 9;
    tower.add(seg);
    for (const [dx, dz] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const pin = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3.5, 4), m.rock);
      pin.position.set((dx * s) / 2, 9 + i * 9 + 1.6, (dz * s) / 2);
      tower.add(pin);
    }
  }
  const spire = new THREE.Mesh(new THREE.ConeGeometry(2.4, 14, 4, 1, true), m.stoneDark);
  spire.position.y = levels * 9 + 6;
  spire.rotation.y = Math.PI / 4;
  // Broken: tilted and cut short.
  spire.scale.y = 0.7;
  spire.rotation.z = 0.12;
  tower.add(spire);
  tower.position.set(-4, 0, nave / 2 + 4);
  g.add(tower);
  // Buttresses and fallen blocks.
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(stoneBox(1.4, wallH * 0.8, 3), m.stoneDark);
    b.position.set(-8.4, (wallH * 0.8) / 2, -nave / 2 + 3 + i * 7);
    g.add(b);
  }
  return shadowy(g);
}

/**
 * A bridge crossing the ravine from south to north at a given x: arched
 * spans standing on the ravine floor, deck at ledge level, with the span(s)
 * listed in `broken` collapsed. Seen from the ledge you look along its side,
 * so the arches show, as in the title art.
 */
function crossingBridge(m: Mats, x: number, broken: number[]): THREE.Group {
  const g = new THREE.Group();
  const zc = ravineZ(x);
  const spanLen = 18;
  const spans = 4;
  const deckY = 4.2;
  const z0 = zc + (spans * spanLen) / 2;
  for (let i = 0; i < spans; i++) {
    const z = z0 - i * spanLen - spanLen / 2;
    const ground = Math.min(heightAt(x, z - spanLen / 2), heightAt(x, z + spanLen / 2), heightAt(x, z));
    const h = deckY - ground + 3;
    if (broken.includes(i)) {
      // Only the stumps of the piers remain, and rubble on the ravine floor.
      for (const dz of [-spanLen / 2 + 1.2, spanLen / 2 - 1.2]) {
        const stump = new THREE.Mesh(stoneBox(4.2, h * R(0.35, 0.6), 3.4), m.stoneDark);
        stump.position.set(x, ground - 3 + (stump.geometry as THREE.BoxGeometry).parameters.height / 2, z + dz);
        g.add(stump);
      }
      for (let k = 0; k < 6; k++) {
        const b = new THREE.Mesh(stoneBox(R(1.5, 3.5), R(1, 2), R(1.5, 3)), m.stoneDark);
        b.position.set(x + R(-5, 5), ground + 0.3, z + R(-6, 6));
        b.rotation.set(R(-0.5, 0.5), R(0, 3), R(-0.5, 0.5));
        g.add(b);
      }
      continue;
    }
    const span = new THREE.Mesh(archSpan(spanLen, h, 4.6, 1), i % 2 ? m.stone : m.stoneDark);
    span.rotation.y = Math.PI / 2; // run along z
    span.position.set(x, ground - 3, z);
    g.add(span);
    // Ragged parapets on both edges.
    for (const side of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        if (rnd() < 0.45) continue;
        const ph = R(0.4, 1.3);
        const block = new THREE.Mesh(stoneBox(0.6, ph, R(1.5, 3.2)), m.stoneDark);
        block.position.set(x + side * 2.0, deckY + ph / 2, z - spanLen / 2 + 2 + k * 3.5);
        g.add(block);
      }
    }
  }
  // Broken ends: jagged blocks where the deck snapped.
  return shadowy(g);
}

function ironTower(m: Mats): THREE.Group {
  // A rusted lattice structure, like the industrial ruin on the right of the art.
  const g = new THREE.Group();
  const H = 30;
  const s = 7;
  const beam = (a: THREE.Vector3, b: THREE.Vector3, r = 0.22) => {
    const len = a.distanceTo(b);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(r, len, r), m.rust);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(mesh);
  };
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const levels = 5;
  for (let l = 0; l < levels; l++) {
    const y0 = (l * H) / levels;
    const y1 = ((l + 1) * H) / levels;
    const k0 = 1 - l * 0.08;
    const k1 = 1 - (l + 1) * 0.08;
    for (let c = 0; c < 4; c++) {
      if (l === levels - 1 && c === 2) continue; // a torn-off corner at the top
      const [ax, az] = corners[c];
      const [bx, bz] = corners[(c + 1) % 4];
      const a0 = new THREE.Vector3((ax * s * k0) / 2, y0, (az * s * k0) / 2);
      const a1 = new THREE.Vector3((ax * s * k1) / 2, y1, (az * s * k1) / 2);
      const b0 = new THREE.Vector3((bx * s * k0) / 2, y0, (bz * s * k0) / 2);
      const b1 = new THREE.Vector3((bx * s * k1) / 2, y1, (bz * s * k1) / 2);
      beam(a0, a1, 0.45);
      beam(a1, b1);
      beam(a0, b1, 0.16);
    }
  }
  // Platforms and a water tank.
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 5, 16, 1, true), m.rust);
  tank.position.y = H - 4;
  g.add(tank);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(s * 0.9, 0.3, s * 0.9), m.iron);
  deck.position.y = H * 0.6;
  g.add(deck);
  return shadowy(g);
}

function brokenColumn(m: Mats, fine: boolean): THREE.Mesh {
  const h = R(2.5, 7);
  return new THREE.Mesh(columnGeometry(rnd, h, h > 6, fine), m.hewn);
}

function ruinedWall(m: Mats, len: number): THREE.Mesh {
  const w = new Masonry(rnd, false);
  w.wall(len, 0.9, skyline(rnd, len, R(2.6, 4.8), 0.6, R(-0.9, 0.9)), [], 0.95, 0.52);
  // From its end, not its middle.
  return new THREE.Mesh(w.build().translate(len / 2, 0, 0), m.hewn);
}

// ---------------------------------------------------------------- the start ledge

function startLedge(m: Mats, root: THREE.Group, q: QualitySettings) {
  // Paving stones under the player, a low broken wall at the edge, and stone
  // posts carrying a sagging chain, as in the foreground of the title art.
  const n = new Noise2D(5);
  const paving: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let x = -12; x <= 12; x += 1.25) {
    for (let z = -12; z <= 14; z += 1.0) {
      const off = (Math.round(z) % 2) * 0.6;
      const px = x + off + R(-0.06, 0.06);
      const pz = z + R(-0.05, 0.05);
      if (Math.hypot(px * 0.8, pz - 1) > 8 + n.noise(px * 0.3, pz * 0.3) * 3.5) continue;
      if (rnd() < 0.3) continue; // missing stones
      dummy.position.set(px, heightAt(px, pz) - 0.03, pz);
      dummy.rotation.set(R(-0.025, 0.025), R(0, 6.3), R(-0.025, 0.025));
      dummy.scale.set(R(0.8, 1.22), 1, R(0.72, 1.05));
      dummy.updateMatrix();
      paving.push(dummy.matrix.clone());
    }
  }
  const flags = flagGeometries(rnd, q.tier !== 'low');
  const tint = new THREE.Color();
  flags.forEach((g, f) => {
    const mine = paving.filter((_, i) => i % flags.length === f);
    const pave = new THREE.InstancedMesh(g, m.hewn, mine.length);
    mine.forEach((mat, i) => {
      pave.setMatrixAt(i, mat);
      const v = R(0.36, 0.62);
      pave.setColorAt(i, tint.setRGB(v, v * R(0.95, 1), v * R(0.9, 1)));
    });
    pave.receiveShadow = true;
    root.add(pave);
  });

  // Edge wall along the north rim (towards the ravine) and posts with chains.
  const posts: THREE.Vector3[] = [];
  for (let i = 0; i < 6; i++) {
    const x = -12.5 + i * 5;
    const z = -10.5 + Math.sin(i * 1.3) * 0.8;
    const mason = new Masonry(rnd, q.tier !== 'low');
    mason.stone(0, 0.05, 0, 1.15, 0.5, 1.15, 0.7, 0, 1.6);
    for (let k = 0; k < 4; k++) mason.stone(R(-0.03, 0.03), 0.52 + k * 0.46, R(-0.03, 0.03), 0.86, 0.47, 0.86, R(0.65, 0.95), 0, 1.6);
    mason.stone(0, 2.28, 0, 1.08, 0.24, 1.08, 0.9, 0, 1.6);
    const post = new THREE.Mesh(mason.build(), m.hewn);
    place(post, x, z, 0);
    post.rotation.set(R(-0.04, 0.04), R(-0.1, 0.1), R(-0.04, 0.04));
    root.add(shadowy(post));
    posts.push(new THREE.Vector3(x, post.position.y + 2, z));
    colliders.circle(x, z, 0.7);
    if (i < 5 && rnd() < 0.8) {
      const low = new Masonry(rnd, q.tier !== 'low');
      low.wall(3.8, 0.7, skyline(rnd, 3.8, R(0.5, 1), 0.25, R(-0.8, 0.8)), [], 0.9, 0.3);
      const wall = new THREE.Mesh(low.build(), m.hewn);
      place(wall, x + 2.5, z + 0.2, 0.1);
      root.add(shadowy(wall));
    }
  }
  for (let i = 0; i < posts.length - 1; i++) {
    if (i === 2) continue; // broken chain hangs down
    root.add(chain(m, posts[i], posts[i + 1], 1.1, q));
  }
  // Invisible fence so the player cannot walk off the ledge at the posts.
  colliders.segment(-14, -10.6, 14, -10.6, 0.5);

  // Steps down to the west, so the ledge is not a trap.
  for (let s = 0; s < 8; s++) {
    const slab = new Masonry(rnd, q.tier !== 'low');
    slab.stone(-0.76, 0, 0, 1.5, 0.35, 1.2, R(0.6, 0.85), 0, 1.6);
    slab.stone(0.76, 0, 0, 1.5, 0.35, 1.2, R(0.6, 0.85), 0, 1.6);
    const step = new THREE.Mesh(slab.build(), m.hewn);
    const x = -16 - s * 1.1;
    place(step, x, 4, 0.1);
    step.rotation.y = Math.PI / 2;
    root.add(shadowy(step, false));
  }
}

// ---------------------------------------------------------------- chains

let linkGeo: THREE.BufferGeometry | null = null;

export function chain(m: Mats, a: THREE.Vector3, b: THREE.Vector3, sag: number, q: QualitySettings) {
  if (!linkGeo) {
    linkGeo = new THREE.TorusGeometry(0.11, 0.032, 6, q.tier === 'low' ? 8 : 12);
    linkGeo.scale(1, 1.6, 1);
  }
  const pts: THREE.Vector3[] = [];
  const len = a.distanceTo(b);
  const count = Math.max(4, Math.round(len / 0.3));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pts.push(p);
  }
  const mesh = new THREE.InstancedMesh(linkGeo, m.iron, count);
  const d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    d.position.copy(p0).lerp(p1, 0.5);
    d.lookAt(p1);
    d.rotateX(Math.PI / 2);
    if (i % 2) d.rotateY(Math.PI / 2);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A giant chain rising out of the ground into the haze. */
function giantChain(m: Mats, x: number, z: number, angle: number, q: QualitySettings) {
  // Built at 1/7 scale from the origin, then scaled up about its base.
  const scale = 7;
  const dir = new THREE.Vector3(Math.cos(angle) * 0.5, 1, Math.sin(angle) * 0.5).normalize();
  const g = chain(m, new THREE.Vector3(), dir.multiplyScalar(70 / scale), 0.3, q);
  const holder = new THREE.Group();
  holder.add(g);
  holder.position.set(x, heightAt(x, z) - 1, z);
  holder.scale.setScalar(scale);
  return holder;
}

// ---------------------------------------------------------------- trees

export function treeGeometry(seed: number): THREE.BufferGeometry {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (base: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    const end = base.clone().addScaledVector(dir, len);
    const geo = new THREE.CylinderGeometry(rad * 0.62, rad, len, depth > 2 ? 7 : 5, 1, false);
    geo.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    geo.applyQuaternion(q);
    geo.translate(base.x, base.y, base.z);
    parts.push(geo);
    if (depth <= 0 || rad < 0.025) return;
    const kids = depth > 2 ? 2 + Math.floor(r() * 2) : 2;
    for (let k = 0; k < kids; k++) {
      const nd = dir
        .clone()
        .add(new THREE.Vector3((r() - 0.5) * 1.6, (r() - 0.2) * 0.8, (r() - 0.5) * 1.6))
        .normalize();
      // Gnarled: branches droop and twist.
      nd.y = Math.max(nd.y, -0.2);
      grow(end, nd.normalize(), len * (0.6 + r() * 0.2), rad * 0.62, depth - 1);
    }
  };
  const trunkDir = new THREE.Vector3((r() - 0.5) * 0.3, 1, (r() - 0.5) * 0.3).normalize();
  grow(new THREE.Vector3(0, -0.3, 0), trunkDir, 3 + r() * 2, 0.32 + r() * 0.12, 4);
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!;
  // Bark UVs: wrap around, stretch along height.
  merged.computeVertexNormals();
  return merged;
}

// ---------------------------------------------------------------- grass

function grassBlades(): THREE.BufferGeometry {
  // One tuft of dry grass: thin blades that taper to a point and lean out.
  const parts: THREE.BufferGeometry[] = [];
  const g = mulberry32(77);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const tall = 0.22 + g() * 0.42;
    const lean = tall * (0.25 + g() * 0.7);
    const wide = 0.006 + g() * 0.006;
    const at = Math.sqrt(i / 11) * 0.13;
    const pos: number[] = [];
    // Two steps up the blade, then the tip.
    const row = (k: number) => [lean * k * k, tall * k] as const;
    const [o1, y1] = row(0.55);
    const [o2, y2] = row(1);
    const pt = (out: number, y: number, side: number) => pos.push(Math.cos(a) * (at + out) - Math.sin(a) * side, y, Math.sin(a) * (at + out) + Math.cos(a) * side);
    pt(0, 0, -wide), pt(0, 0, wide), pt(o1, y1, wide * 0.8);
    pt(0, 0, -wide), pt(o1, y1, wide * 0.8), pt(o1, y1, -wide * 0.8);
    pt(o1, y1, -wide * 0.8), pt(o1, y1, wide * 0.8), pt(o2, y2, 0);
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // Lit like the ground it grows from.
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, n) => (n % 3 === 1 ? 1 : 0)), 3));
    parts.push(blade);
  }
  return mergeGeometries(parts)!;
}

// ---------------------------------------------------------------- scattering

function scatterPoint(minDist = 0): { x: number; z: number } | null {
  for (let t = 0; t < 20; t++) {
    const x = R(-WALK_LIMIT - 40, WALK_LIMIT + 40);
    const z = R(-WALK_LIMIT - 40, WALK_LIMIT + 40);
    if (Math.hypot(x, z - 2) < Math.max(minDist, 16)) continue;
    if (roadAt(x, z).d < 5) continue;
    return { x, z };
  }
  return null;
}

/** Grass is only drawn this far from the camera (metres). */
export const GRASS_RANGE = 70;

export interface Props {
  root: THREE.Group;
  mats: Mats;
  grass: THREE.InstancedMesh | null;
  grassMaterial: THREE.MeshStandardMaterial | null;
}

export function buildProps(q: QualitySettings): Props {
  const mats: Mats = {
    stone: photoMaterial('block'),
    stoneDark: photoMaterial('block', { color: 0xa39c96 }),
    hewn: photoMaterial('rock', { roughness: 1.35, vertexColors: true, color: new THREE.Color(1.74, 1.86, 1.86) }),
    rock: photoMaterial('rock', { roughness: 1.3 }),
    bark: photoMaterial('bark'),
    rust: photoMaterial('rust'),
    iron: photoMaterial('rust', { color: 0x77706a }),
  };
  const root = new THREE.Group();

  startLedge(mats, root, q);
  dressRoad(mats, root, q);

  // Landmarks, placed to echo the title art: cathedral left, iron tower right,
  // broken aqueduct across the ravine ahead.
  const cath = place(cathedral(mats), -95, -150, 1);
  cath.rotation.y = 0.35;
  root.add(cath);
  colliders.box(-95, -150, 9, 19, 0.35);

  const tower = place(ironTower(mats), 110, -135, 0.5);
  root.add(tower);
  colliders.box(110, -135, 4, 4, 0);

  root.add(crossingBridge(mats, -26, [2]));
  root.add(crossingBridge(mats, 31, [1]));

  for (const [x, z, a] of [
    [-75, -125, 0.4],
    [85, -100, 2.2],
    [-185, -20, 1.1],
  ] as const) {
    root.add(giantChain(mats, x, z, a, q));
    colliders.circle(x, z, 2.5);
  }

  // Scattered ruins.
  const ruinCount = q.tier === 'low' ? 26 : q.tier === 'medium' ? 40 : 55;
  for (let i = 0; i < ruinCount; i++) {
    const p = scatterPoint(25);
    if (!p) continue;
    const kind = rnd();
    let obj: THREE.Object3D;
    if (kind < 0.45) {
      const len = R(6, 14);
      obj = ruinedWall(mats, len);
      const rot = R(0, Math.PI);
      obj.rotation.y = rot;
      colliders.segment(
        p.x,
        p.z,
        p.x + Math.cos(rot) * len,
        p.z - Math.sin(rot) * len,
        0.6,
      );
    } else if (kind < 0.8) {
      obj = brokenColumn(mats, false);
      colliders.circle(p.x, p.z, 0.8);
    } else {
      obj = new THREE.Group();
      for (let k = 0; k < 6; k++) {
        const gs = new THREE.Mesh(graveGeometry(rnd, k % 4, false), mats.hewn);
        gs.position.set(R(-4, 4), 0, R(-4, 4));
        gs.rotation.set(R(-0.2, 0.2), R(-0.4, 0.4), R(-0.15, 0.15));
        obj.add(gs);
      }
    }
    root.add(shadowy(place(obj, p.x, p.z, 0.25)));
  }

  // Dead trees: a few shapes, many instances.
  const treeVariants = [1, 2, 3, 4].map((s) => treeGeometry(s * 17));
  const treeCount = q.tier === 'low' ? 60 : q.tier === 'medium' ? 120 : 200;
  const perVariant = Math.ceil(treeCount / treeVariants.length);
  const d = new THREE.Object3D();
  for (const geo of treeVariants) {
    const inst = new THREE.InstancedMesh(geo, mats.bark, perVariant);
    for (let i = 0; i < perVariant; i++) {
      const p = scatterPoint(14) ?? { x: 0, z: -200 };
      d.position.set(p.x, heightAt(p.x, p.z) - 0.2, p.z);
      d.rotation.set(R(-0.08, 0.08), R(0, Math.PI * 2), R(-0.08, 0.08));
      d.scale.setScalar(R(0.8, 1.6));
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
      colliders.circle(p.x, p.z, 0.45 * d.scale.x);
    }
    inst.castShadow = true;
    inst.receiveShadow = true;
    root.add(inst);
  }
  // Two big dead trees on the ledge's flanks, framing the view like the art.
  for (const [x, z, s] of [
    [-19, -4, 2.1],
    [18, -8, 1.7],
  ] as const) {
    const t = new THREE.Mesh(treeVariants[x < 0 ? 0 : 2], mats.bark);
    place(t, x, z, 0.2);
    t.scale.setScalar(s);
    root.add(shadowy(t));
    colliders.circle(x, z, 0.8);
  }

  // Rocks.
  const rockVariants: Scan[] = q.tier === 'low' ? ['flat', 'block'] : ['flat', 'block', 'jagged'];
  const perRock = Math.ceil(q.rockCount / rockVariants.length);
  const nrm = new THREE.Vector3();
  for (const kind of rockVariants) {
    const inst = new THREE.InstancedMesh(scanGeo(kind, true), scanMat, perRock);
    // As wide as the numbers below say, whatever the scan's own size.
    const unit = 2 / Math.max(...scanSize(kind));
    for (let i = 0; i < perRock; i++) {
      const p = scatterPoint(8) ?? { x: 0, z: -200 };
      const big = rnd() < 0.12;
      const s = big ? R(1.8, 4) : R(0.25, 1);
      normalAt(p.x, p.z, nrm);
      d.position.set(p.x, heightAt(p.x, p.z) - s * 0.15, p.z);
      d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
      d.rotateY(R(0, Math.PI * 2));
      d.scale.set(s * R(0.8, 1.3), s, s * R(0.8, 1.3)).multiplyScalar(unit);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
      if (s > 0.6) colliders.circle(p.x, p.z, s * 0.9);
    }
    inst.castShadow = q.tier !== 'low';
    inst.receiveShadow = true;
    root.add(inst);
  }

  // Dead grass, swaying in the wind (vertex shader).
  let grass: THREE.InstancedMesh | null = null;
  let grassMaterial: THREE.MeshStandardMaterial | null = null;
  if (q.grassCount > 0) {
    grassMaterial = new THREE.MeshStandardMaterial({
      color: 0xb39c72,
      roughness: 1,
      side: THREE.DoubleSide,
    });
    const uTime = { value: 0 };
    grassMaterial.userData.uTime = uTime;
    grassMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          vec3 transformed = vec3(position);
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3]);
            float sway = sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.21) * 0.5
                       + sin(uTime * 3.1 + ip.x * 0.9) * 0.15;
            transformed.x += sway * position.y * position.y * 0.5;
            transformed.z += sway * position.y * position.y * 0.25;
            // Shrink into the ground with distance; beyond GRASS_RANGE whole
            // patches are not drawn at all (see main.ts), so it never pops.
            float gd = distance(ip.xz, cameraPosition.xz);
            transformed *= 1.0 - smoothstep(${(GRASS_RANGE * 0.7).toFixed(1)}, ${(GRASS_RANGE - 4).toFixed(1)}, gd);
          #endif
          `,
        );
    };
    const geo = grassBlades();
    grass = new THREE.InstancedMesh(geo, grassMaterial, q.grassCount);
    const color = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < q.grassCount * 3 && placed < q.grassCount; i++) {
      // Denser near the start, where the player is first.
      const near = rnd() < 0.45;
      const x = near ? R(-80, 80) : R(-WALK_LIMIT, WALK_LIMIT);
      const z = near ? R(-90, 60) : R(-WALK_LIMIT, WALK_LIMIT);
      if (Math.hypot(x * 0.8, z - 1) < 7) continue; // not on the paving
      const y = heightAt(x, z);
      normalAt(x, z, nrm);
      if (nrm.y < 0.85) continue; // not on cliffs
      if (ashiness(x, z) > 0.7 && rnd() < 0.7) continue; // patchy
      d.position.set(x, y - 0.03, z);
      d.rotation.set(0, R(0, Math.PI * 2), 0);
      const s = R(0.6, 1.5) * (1 - smoothstep(-6, -16, y) * 0.5);
      d.scale.set(s, s * R(0.7, 1.4), s);
      d.updateMatrix();
      grass.setMatrixAt(placed, d.matrix);
      color.setHSL(R(0.08, 0.12), R(0.2, 0.35), R(0.22, 0.38));
      grass.setColorAt(placed, color);
      placed++;
    }
    grass.count = placed;
    grass.receiveShadow = true;
    grass.name = 'grass';
    root.add(grass);
  }

  return { root, mats, grass, grassMaterial };
}

export { pick };

import * as THREE from 'three';
import { heightAt } from './terrain';
import { colliders } from './collision';
import { mulberry32 } from './noise';
import { ARENA, GATE, roadAt, roadEdge } from './route';
import { smokePuff, softDot } from './textures';
import { buildSword } from './sword';
import type { QualitySettings } from './quality';
import { boxUV, gravestone, rockGeometry, stoneBox, treeGeometry, type Mats } from './props';

// What stands along the road (route.ts): rocks on its banks, the ruined yard,
// braziers to show the way, the bonfires, the gate and its fog, and the ring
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

export interface Site {
  root: THREE.Group;
  update(dt: number, time: number, hero: THREE.Vector3): void;
  /** 1 the fog stands in the gate, 0 it is gone. */
  fog: number;
  /** Where embers were dropped, if anywhere. */
  drop(at: THREE.Vector3 | null): void;
  /** A burst of flame at a bonfire just lit. */
  flare(b: Bonfire): void;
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

  // Rocks shoulder to shoulder along the foot of the banks.
  const edge = roadEdge(2.5, 0.9);
  const shapes = [3, 5, 9].map((s) => rockGeometry(s));
  const d = new THREE.Object3D();
  const rocks: THREE.Matrix4[][] = shapes.map(() => []);
  for (const e of edge) {
    // Leave the view from the ledge open to the north, and the gate clear.
    if (e.z < 0 && e.x > -13) continue;
    if (Math.hypot(e.x - GATE.x, e.z - GATE.z) < 6.5) continue;
    const rows = roadAt(e.x, e.z).bank > 2 ? 2 : 1;
    for (let k = 0; k < rows; k++) {
      if (r() < 0.18) continue;
      const out = k * 2.2 + R(r, 0, 0.8);
      const x = e.x + e.nx * out + R(r, -0.6, 0.6);
      const z = e.z + e.nz * out + R(r, -0.6, 0.6);
      const s = R(r, 0.6, 1.15) * (k ? 1.35 : 1);
      d.position.set(x, heightAt(x, z) - s * 0.2, z);
      d.rotation.set(R(r, -0.3, 0.3), R(r, 0, 6.3), R(r, -0.3, 0.3));
      d.scale.set(s * R(r, 0.8, 1.25), s * R(r, 0.8, 1.7), s * R(r, 0.8, 1.25));
      d.updateMatrix();
      rocks[Math.floor(r() * 3)].push(d.matrix.clone());
    }
  }
  shapes.forEach((g, i) => {
    const inst = new THREE.InstancedMesh(g, m.rock, rocks[i].length);
    rocks[i].forEach((mat, k) => inst.setMatrixAt(k, mat));
    inst.castShadow = q.tier !== 'low';
    inst.receiveShadow = true;
    root.add(inst);
  });

  for (const [x, z, rot, n] of WALLS) {
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const h = R(r, 0.9, 3.6);
      const b = new THREE.Mesh(stoneBox(2.2, h, 0.9), r() < 0.7 ? m.wall : m.stoneDark);
      b.position.set((i - (n - 1) / 2) * 2.2, h / 2, R(r, -0.1, 0.1));
      g.add(b);
    }
    g.rotation.y = rot;
    at(g, x, z, 0.3);
    colliders.box(x, z, n * 1.1, 0.5, rot);
  }
  const column = (x: number, z: number, h: number) => {
    const g = new THREE.Group();
    const c = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.55, 0.62, h, 10)), m.stone);
    c.position.y = h / 2;
    const base = new THREE.Mesh(stoneBox(1.6, 0.6, 1.6), m.stoneDark);
    base.position.y = 0.3;
    g.add(c, base);
    if (h > 6) {
      const cap = new THREE.Mesh(stoneBox(1.7, 0.5, 1.7), m.stoneDark);
      cap.position.y = h;
      g.add(cap);
    }
    g.rotation.y = R(r, 0, 1);
    at(g, x, z);
    colliders.circle(x, z, 0.9);
  };
  for (const [x, z, h] of COLUMNS) column(x, z, h);

  // Graves by the way.
  for (const [cx, cz, n] of [[-37.5, -13.5, 6], [-31, 0.6, 3], [-66.5, -78.5, 5]] as const)
    for (let i = 0; i < n; i++) {
      const g = gravestone(m);
      g.rotation.set(R(r, -0.2, 0.2), R(r, -0.5, 0.5), R(r, -0.16, 0.16));
      const x = cx + ((i % 3) - 1) * 1.5 + R(r, -0.2, 0.2);
      const z = cz + Math.floor(i / 3) * 1.9;
      at(g, x, z, 0.1);
      colliders.circle(x, z, 0.35);
    }
  const tree = new THREE.Mesh(treeGeometry(51), m.bark);
  at(tree, -70.5, -84.8);
  tree.scale.setScalar(1.3);
  colliders.circle(-70.5, -84.8, 0.6);

  // The court: broken columns in a ring, taller towards the cathedral.
  const ring = 11;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2 + 0.28;
    const x = ARENA.x + Math.cos(a) * (ARENA.r - 1.5);
    const z = ARENA.z + Math.sin(a) * (ARENA.r - 1.5);
    if (Math.hypot(x - GATE.x, z - GATE.z) < 5.5) continue;
    column(x, z, i % 3 === 1 ? R(r, 1.2, 2.4) : R(r, 4.5, 7.5));
  }
  const slab = boxUV(new THREE.BoxGeometry(1.5, 0.16, 1.1), 0.35);
  const pave: THREE.Matrix4[] = [];
  for (let ringR = 1.6; ringR < ARENA.r - 2.5; ringR += 1.35)
    for (let a = 0; a < Math.PI * 2; a += 1.62 / ringR) {
      if (r() < 0.16 + ringR * 0.028) continue;
      const x = ARENA.x + Math.cos(a) * ringR;
      const z = ARENA.z + Math.sin(a) * ringR;
      d.position.set(x, heightAt(x, z) - 0.055, z);
      d.rotation.set(R(r, -0.02, 0.02), -a + Math.PI / 2, R(r, -0.02, 0.02));
      d.scale.set(R(r, 0.92, 1), R(r, 0.7, 1.1), R(r, 0.92, 1.05));
      d.updateMatrix();
      pave.push(d.matrix.clone());
    }
  const floor = new THREE.InstancedMesh(slab, m.rock, pave.length);
  const tint = new THREE.Color();
  pave.forEach((mat, i) => {
    floor.setMatrixAt(i, mat);
    const v = R(r, 0.45, 0.85);
    floor.setColorAt(i, tint.setRGB(v, v * 0.97, v * 0.93));
  });
  floor.receiveShadow = true;
  root.add(floor);

  // The gate: two piers with walls running into the banks, and a pointed arch.
  const g = new THREE.Group();
  const half = GATE.half;
  for (const s of [-1, 1]) {
    const pier = new THREE.Mesh(stoneBox(1.6, 7.2, 1.8), m.stone);
    pier.position.set(s * (half + 0.55), 3.2, 0);
    const foot = new THREE.Mesh(stoneBox(2.1, 1, 2.3), m.stoneDark);
    foot.position.set(s * (half + 0.55), 0.3, 0);
    const wall = new THREE.Mesh(stoneBox(5, 5.6, 1.2), m.wall);
    wall.position.set(s * (half + 3.8), 2.6, 0);
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2.6, 4), m.rock);
    spike.position.set(s * (half + 0.55), 8.1, 0);
    spike.rotation.y = Math.PI / 4;
    g.add(pier, foot, wall, spike);
  }
  const arch = new THREE.Shape();
  arch.moveTo(-half - 0.5, 0);
  arch.lineTo(-half - 0.5, 2.6);
  arch.lineTo(half + 0.5, 2.6);
  arch.lineTo(half + 0.5, 0);
  arch.lineTo(half - 0.2, 0);
  arch.quadraticCurveTo(half * 0.75, 1.3, 0, 2);
  arch.quadraticCurveTo(-half * 0.75, 1.3, -half + 0.2, 0);
  arch.closePath();
  const top = new THREE.Mesh(boxUV(new THREE.ExtrudeGeometry(arch, { depth: 1.3, bevelEnabled: false })), m.stone);
  top.position.set(0, 4.4, -0.65);
  g.add(top);
  g.rotation.y = Math.atan2(GATE.nx, GATE.nz);
  at(g, GATE.x, GATE.z, 0.1);

  // Braziers: an iron bowl on three legs.
  for (const [x, z] of BRAZIERS) {
    const b = new THREE.Group();
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.26, 10), m.iron);
    bowl.position.y = 1.22;
    b.add(bowl);
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.3, 5), m.iron);
      const a = (k / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.2, 0.6, Math.sin(a) * 0.2);
      leg.rotation.set(Math.sin(a) * 0.17, 0, -Math.cos(a) * 0.17);
      b.add(leg);
    }
    at(b, x, z, 0.02);
    colliders.circle(x, z, 0.35);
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
  BRAZIERS.forEach(([x, z], i) => setFlame(i, x, heightAt(x, z) + 1.26, z, 0.75, 1.05));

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
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(GATE.half * 2 + 0.4, 6.4), fogMat);
  veil.position.set(GATE.x, heightAt(GATE.x, GATE.z) + 3.1, GATE.z);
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

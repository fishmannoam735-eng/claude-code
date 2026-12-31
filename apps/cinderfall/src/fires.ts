import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { photoMaterial, type Surface } from './photos';
import { scanMesh, scanSize, type Scan } from './scans';

// Everything that burns: the flames, the glowing coals, and the bonfire
// itself: a ring of scanned stones round a bed of ash, with charred logs
// leaning together over the embers.

type Rnd = () => number;
const R = (r: Rnd, a: number, b: number) => a + (b - a) * r();

const NOISE = /* glsl */ `
  float fh(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p) { return fn(p) * 0.55 + fn(p * 2.03 + 7.1) * 0.29 + fn(p * 4.1 + 3.7) * 0.16; }`;

/** Flames: cards that turn to the camera, one draw for all of them. A fire is several, each burning in its own time. */
export function flames(count: number) {
  const card = new THREE.PlaneGeometry(1, 1);
  card.translate(0, 0.5, 0);
  const time = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    // Light added, but the thick of the flame also hides a little of what is behind it: it keeps its colour against a bright sky.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vSeed; varying float vFade;
      void main() {
        vUv = uv;
        vec3 at = instanceMatrix[3].xyz;
        float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz);
        vSeed = fract(at.x * 3.71 + at.z * 5.13) * 40.0;
        vec3 to = cameraPosition - at; to.y = 0.0; to = normalize(to + vec3(1e-4));
        vec3 side = vec3(to.z, 0.0, -to.x);
        vec3 p = at + side * position.x * w + vec3(0.0, position.y * h, 0.0);
        vFade = exp(-distance(cameraPosition, at) * 0.012);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vFade;
      ${NOISE}
      void main() {
        float y = vUv.y, x = (vUv.x - 0.5) * 2.0, t = uTime + vSeed;
        // The whole of it leans and curls, more the higher it gets; then tongues tear off at the edges.
        x += (fbm(vec2(vSeed, y * 1.5 - t * 1.25)) - 0.5) * 1.5 * y;
        float curl = fbm(vec2(x * 1.9 + vSeed, y * 2.0 - t * 1.7));
        float lick = fbm(vec2(x * 3.6 + curl * 1.7 + vSeed * 2.0, y * 2.7 - t * 2.7));
        float wide = mix(0.62, 0.8, smoothstep(0.0, 0.2, y)) * pow(max(0.0, 1.0 - y), 0.62);
        float body = 1.0 - abs(x) / (wide + 1e-3);
        float heat = body * 0.95 + 0.42 - lick * (0.75 + 1.25 * y) - y * 0.28;
        heat *= smoothstep(1.0, 0.78, abs(vUv.x - 0.5) * 2.0) * smoothstep(1.0, 0.8, y);
        heat *= smoothstep(-0.02, 0.13, y + 0.05 * curl);
        float a = smoothstep(0.02, 0.3, heat);
        // Red at the thin edges, orange through the body, yellow only where it is thickest and low.
        float hot = heat * (1.12 - 0.55 * y);
        vec3 c = mix(vec3(0.42, 0.035, 0.004), vec3(1.05, 0.21, 0.02), smoothstep(0.05, 0.36, hot));
        c = mix(c, vec3(1.5, 0.62, 0.13), smoothstep(0.34, 0.68, hot));
        c = mix(c, vec3(1.8, 1.15, 0.45), smoothstep(0.7, 1.05, hot));
        gl_FragColor = vec4(c * a * vFade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = a * 0.5 * vFade;
      }`,
  });
  const mesh = new THREE.InstancedMesh(card, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, time };
}

/**
 * A charred surface with fire in its cracks. Each point's `glow` says how
 * near the heart of the fire a point is; `heat` is how hard it burns (0: out).
 * With an `edge` (metres from the middle) it thins out into the ground there.
 */
export function emberMaterial(surface: Surface, heat: { value: number }, time: { value: number }, opts: THREE.MeshStandardMaterialParameters = {}, edge = 0) {
  const m = photoMaterial(surface, { ...opts, transparent: edge > 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHeat = heat;
    sh.uniforms.uFireT = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow; varying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow; vAt = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uHeat, uFireT; varying float vGlow; varying vec3 vAt;${NOISE}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          vec2 p = vAt.xz * 11.0 + vAt.y * vec2(7.0, 9.0);
          float a = fbm(p), b = fbm(p * 2.3 + a * 2.0);
          float crack = 1.0 - smoothstep(0.0, 0.11, abs(b - 0.5));
          ${edge ? `diffuseColor.a *= smoothstep(${edge.toFixed(2)}, ${(edge * 0.62).toFixed(2)}, length(vAt.xz) + 0.25 * (a - 0.5));` : ''}
          float breath = 0.7 + 0.3 * sin(uFireT * 1.7 + a * 9.0);
          float g = vGlow * uHeat;
          float k = smoothstep(0.25, 1.0, g * (0.55 + 0.9 * a)) * breath;
          totalEmissiveRadiance += vec3(1.0, 0.16, 0.015) * k * (0.35 + 1.5 * crack) + vec3(1.0, 0.45, 0.08) * k * k * crack * 1.3;
        }`);
  };
  m.customProgramCacheKey = () => 'ember' + edge;
  return m;
}

const glowing = (g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number) => {
  const p = g.attributes.position;
  const c = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) c[i] = Math.max(0, Math.min(1, f(p.getX(i), p.getY(i), p.getZ(i))));
  g.setAttribute('glow', new THREE.BufferAttribute(c, 1));
  return g;
};
const together = (l: THREE.BufferGeometry[]) => mergeGeometries(l.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** A lump of charcoal. */
function coal(r: Rnd, size: number, fine: boolean) {
  const g = new THREE.IcosahedronGeometry(size, fine ? 1 : 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  const [a, b, c] = [r() * 9, r() * 9, r() * 9];
  // (By place, not by point: the corners of its faces are listed once for each.)
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i) / size, p.getY(i) / size, p.getZ(i) / size];
    const k = 1 + 0.2 * Math.sin(x * 5 + a) + 0.17 * Math.sin(y * 6 + b) + 0.17 * Math.sin(z * 5 + c);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g.rotateY(r() * 6);
}

/** A burnt log along y, from its foot, knotted and split. */
function log(r: Rnd, len: number, rad: number, fine: boolean) {
  const round = fine ? 12 : 8;
  const g = new THREE.CylinderGeometry(rad * R(r, 0.62, 0.85), rad, len, round, fine ? 9 : 5);
  const p = g.attributes.position as THREE.BufferAttribute;
  const [s, u] = [r() * 9, r() * 9];
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const a = Math.atan2(z, x);
    const k = 1 + 0.13 * Math.sin(a * 3 + s) + 0.1 * Math.sin(a * 5 + y * 9 + u) + 0.09 * Math.sin(y * 13 + s);
    p.setXYZ(i, x * k + 0.03 * Math.sin((y / len) * 3 + s), y + (Math.abs(y) > len * 0.49 ? 0.035 * Math.sin(a * 2 + u) : 0), z * k + 0.025 * Math.sin((y / len) * 4 + u));
  }
  g.computeVertexNormals();
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + s, uv.getY(i) * len * 1.3 + u);
  return g.translate(0, len / 2, 0);
}

export interface Pyre {
  root: THREE.Group;
  /** 0 out, 1 burning, more as it flares. */
  heat: { value: number };
}

/** The bonfire, its middle at the ground. */
export function buildPyre(r: Rnd, time: { value: number }, fine: boolean): Pyre {
  const root = new THREE.Group();
  const heat = { value: 0 };

  // The bed: a low heap of ash, uneven, running out into the ground.
  const rings = fine ? 12 : 6;
  const heapG = new THREE.RingGeometry(0.0001, 1.2, fine ? 40 : 20, rings).rotateX(-Math.PI / 2);
  const hp = heapG.attributes.position as THREE.BufferAttribute;
  const [q1, q2] = [r() * 9, r() * 9];
  for (let i = 0; i < hp.count; i++) {
    const [x, z] = [hp.getX(i), hp.getZ(i)];
    const d = Math.hypot(x, z) / 1.2;
    const lumps = 0.022 * Math.sin(x * 11 + q1) * Math.sin(z * 12 + q2) + 0.014 * Math.sin(x * 23 + q2 + z * 9);
    hp.setY(i, 0.2 * Math.max(0, 1 - d * d) ** 1.4 + lumps * (1 - d) - 0.05 * d ** 6);
  }
  heapG.computeVertexNormals();
  const uv = heapG.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, hp.getX(i) * 0.7 + q1, hp.getZ(i) * 0.7);
  glowing(heapG, (x, _y, z) => 1.25 - Math.hypot(x, z) * 2.1);
  const ash = new THREE.Mesh(heapG, emberMaterial('ash', heat, time, { color: 0xb9b4ae, depthWrite: false }, 1.2));
  ash.receiveShadow = true;
  root.add(ash);

  // Logs leaning in on one another, and a few fallen flat; charcoal between them.
  const wood: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  const stand = fine ? 7 : 5;
  for (let i = 0; i < stand; i++) {
    const a = (i / stand) * Math.PI * 2 + R(r, -0.25, 0.25);
    const g = log(r, R(r, 0.62, 0.92), R(r, 0.05, 0.075), fine);
    const lean = R(r, 0.75, 1.0);
    m.makeRotationFromEuler(e.set(-Math.cos(a) * lean, 0, Math.sin(a) * lean, 'YXZ'));
    g.applyMatrix4(m).translate(Math.sin(a) * 0.55, 0.05, Math.cos(a) * 0.55);
    wood.push(g);
  }
  for (let i = 0; i < 3; i++) {
    const g = log(r, R(r, 0.45, 0.7), R(r, 0.04, 0.06), fine).rotateX(Math.PI / 2).rotateY(r() * 6.3);
    const a = r() * 6.3;
    wood.push(g.translate(Math.sin(a) * 0.35, 0.13, Math.cos(a) * 0.35));
  }
  for (let i = 0; i < (fine ? 34 : 18); i++) {
    const a = r() * 6.3;
    const d = Math.sqrt(r()) * 0.62;
    wood.push(coal(r, R(r, 0.028, 0.062), fine).translate(Math.sin(a) * d, 0.2 * (1 - (d / 1.2) ** 2) ** 1.4 + 0.015, Math.cos(a) * d));
  }
  const pile = glowing(together(wood), (x, y, z) => 1.35 - Math.hypot(x, z) * 2.0 - y * 0.75);
  const char = new THREE.Mesh(pile, emberMaterial('bark', heat, time, { color: 0x4a4542 }));
  char.castShadow = char.receiveShadow = true;
  root.add(char);

  // The ring: field stones, blackened, no two alike.
  const kinds: Scan[] = ['block', 'jagged', 'flat', 'block'];
  const n = 10;
  const stones: THREE.BufferGeometry[] = [];
  let mat: THREE.Material | null = null;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R(r, -0.12, 0.12);
    const kind = kinds[Math.floor(r() * kinds.length)];
    const s = scanMesh(kind, true);
    mat = s.material as THREE.Material;
    const k = R(r, 0.36, 0.5) / Math.max(...scanSize(kind));
    s.geometry.rotateY(r() * 6.3).scale(k, k * R(r, 0.9, 1.3), k).translate(Math.sin(a) * R(r, 0.9, 1.0), -0.05, Math.cos(a) * R(r, 0.9, 1.0));
    stones.push(s.geometry);
  }
  const circle = new THREE.Mesh(together(stones), mat!);
  circle.castShadow = circle.receiveShadow = true;
  root.add(circle);
  return { root, heat };
}

/** The coals heaped in a brazier's bowl, for all of them at once. */
export function brazierCoals(at: THREE.Vector3[], r: Rnd, time: { value: number }, fine: boolean) {
  const lumps: THREE.BufferGeometry[] = [];
  for (let i = 0; i < (fine ? 30 : 16); i++) {
    const a = i * 2.4;
    const d = Math.sqrt(i / (fine ? 30 : 16)) * 0.3;
    lumps.push(coal(r, R(r, 0.05, 0.085), fine).translate(Math.sin(a) * d, 1.21 - d * 0.1 + r() * 0.05, Math.cos(a) * d));
  }
  const g = glowing(together(lumps), (x, _y, z) => 1.3 - Math.hypot(x, z) * 1.5);
  const mesh = new THREE.InstancedMesh(g, emberMaterial('bark', { value: 1 }, time, { color: 0x4a4542 }), at.length);
  const m = new THREE.Matrix4();
  at.forEach((p, i) => mesh.setMatrixAt(i, m.makeRotationY(i * 1.7).setPosition(p)));
  return mesh;
}

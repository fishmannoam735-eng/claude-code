import * as THREE from 'three';
import { smokePuff } from './textures';
import { heightAt } from './terrain';

// What a fight throws about: sparks, blood, ash, embers, splinters and dust,
// the marks they leave on the ground, and the streak of a moving blade.
//
// All the bits are one batch, drawn at once. Each is written down when it is
// thrown (where, how fast, how long) and the graphics card works out where it
// has got to, so there is nothing to do for them from frame to frame.

const SPARK = 0;
const PUFF = 1;
const DROP = 2;
const EMBER = 3;
const FLASH = 4;
const CHIP = 5;

const vert = /* glsl */ `
  #define IS(a, b) (abs(a - b) < 0.5)
  attribute vec4 aFrom;  // where, and when
  attribute vec4 aVel;   // how fast, and for how long
  attribute vec4 aLook;  // size, kind, chance, ground
  attribute vec4 aCol;   // colour, weight
  uniform float uTime;
  varying vec2 vUv;
  varying vec4 vCol;     // colour, strength
  varying vec3 vWhat;    // kind, age 0..1, chance
  varying float vUp;     // height off the ground, in its own size
  void main() {
    float t = uTime - aFrom.w;
    float k = t / aVel.w;
    if (t < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float kind = aLook.y;
    float seed = aLook.z;
    float drag = IS(kind, 1.0) ? 3.2 : IS(kind, 2.0) ? 1.0 : IS(kind, 5.0) ? 1.0 : 2.2;
    float slow = exp(-drag * t);
    vec3 p = aFrom.xyz + aVel.xyz * (1.0 - slow) / drag;
    p.y -= 0.5 * aCol.w * t * t;
    vec3 v = aVel.xyz * slow - vec3(0.0, aCol.w * t, 0.0);
    if (IS(kind, 3.0)) {
      // Embers wander as they rise.
      p.x += sin(t * 3.1 + seed * 40.0) * 0.16 * t;
      p.z += cos(t * 2.7 + seed * 31.0) * 0.16 * t;
    }
    float floorY = aLook.w + 0.015;
    if (p.y < floorY && !IS(kind, 1.0)) { p.y = floorY; v *= 0.0; }
    float size = aLook.x;
    if (IS(kind, 1.0)) size *= 0.45 + 1.35 * sqrt(k);
    if (IS(kind, 4.0)) size *= 1.0 - 0.6 * k;
    vec4 c = viewMatrix * vec4(p, 1.0);
    vec2 q = position.xy;
    vec2 off;
    if (IS(kind, 0.0) || IS(kind, 2.0)) {
      vec2 d = (viewMatrix * vec4(v, 0.0)).xy;
      float s = length(d);
      d = s > 1e-3 ? d / s : vec2(0.0, 1.0);
      float len = size + min(s * (IS(kind, 0.0) ? 0.03 : 0.018), 0.3);
      off = d * q.y * len + vec2(-d.y, d.x) * q.x * size;
    } else {
      float a = seed * 6.283 + (IS(kind, 5.0) ? t * (seed - 0.5) * 40.0 : t * (seed - 0.5) * 1.2);
      off = mat2(cos(a), sin(a), -sin(a), cos(a)) * q * size;
      if (IS(kind, 5.0)) off.x *= 0.45;
    }
    c.xy += off;
    vUp = (p.y + off.y - aLook.w) / max(size, 0.01);
    vUv = q + 0.5;
    vWhat = vec3(kind, k, seed);
    // Not in the lens.
    vCol = vec4(aCol.rgb, IS(kind, 1.0) ? smoothstep(0.5, 2.0, -c.z) : 1.0);
    gl_Position = projectionMatrix * c;
  }
`;

// Premultiplied: light is added, everything else covers what is behind it.
const frag = /* glsl */ `
  #define IS(a, b) (abs(a - b) < 0.5)
  uniform sampler2D uPuff;
  varying vec2 vUv;
  varying vec4 vCol;
  varying vec3 vWhat;
  varying float vUp;
  void main() {
    float k = vWhat.y;
    vec2 q = vUv - 0.5;
    vec4 o;
    if (IS(vWhat.x, 1.0)) {
      float a = texture2D(uPuff, vUv).a * vCol.a * smoothstep(0.0, 0.06, k) * (1.0 - k) * (1.0 - k) * smoothstep(-0.05, 0.3, vUp);
      a *= 0.62;
      o = vec4(vCol.rgb * a, a);
    } else if (IS(vWhat.x, 0.0)) {
      // White hot, then orange, then red.
      float body = (1.0 - smoothstep(0.15, 0.5, abs(q.x))) * (1.0 - smoothstep(0.2, 0.5, abs(q.y)));
      o = vec4(vCol.rgb * mix(vec3(1.0, 0.85, 0.6), vec3(1.0, 0.25, 0.04), smoothstep(0.0, 0.7, k)) * body * (1.0 - k * k), 0.0);
    } else if (IS(vWhat.x, 3.0)) {
      float body = exp(-dot(q, q) * 26.0) - 0.0015;
      float beat = 0.65 + 0.35 * sin(k * 40.0 * (0.5 + vWhat.z) + vWhat.z * 20.0);
      o = vec4(vCol.rgb * max(body, 0.0) * beat * (1.0 - k), 0.0);
    } else if (IS(vWhat.x, 4.0)) {
      float r = length(q) * 2.0;
      float star = max(0.0, 1.0 - abs(q.x * q.y) * 260.0) * max(0.0, 1.0 - r);
      o = vec4(vCol.rgb * (pow(max(0.0, 1.0 - r), 3.0) + star * 0.7) * (1.0 - k) * (1.0 - k), 0.0);
    } else {
      float a = (IS(vWhat.x, 2.0) ? 1.0 - smoothstep(0.3, 0.5, length(q)) : 1.0) * (1.0 - smoothstep(0.75, 1.0, k));
      o = vec4(vCol.rgb * a, a);
    }
    if (o.a + max(o.r, max(o.g, o.b)) < 0.002) discard;
    gl_FragColor = o;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const stainVert = /* glsl */ `
  attribute vec4 aAt;    // where, and when
  attribute vec4 aLie;   // the ground's slope (x, z), size, chance
  attribute vec3 aCol;
  uniform float uTime;
  varying vec2 vUv;
  varying vec4 vCol;
  varying float vSeed;
  void main() {
    float t = uTime - aAt.w;
    float a = smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(14.0, 20.0, t));
    if (a <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 q = position.xy * aLie.z;
    vUv = position.xy * 2.0;
    vCol = vec4(aCol, a);
    vSeed = aLie.w;
    vec3 p = aAt.xyz + vec3(q.x, q.x * aLie.x + q.y * aLie.y + 0.02, q.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
const stainFrag = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vCol;
  varying float vSeed;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = vUv * 2.6 + vSeed * 90.0;
    float e = length(vUv) + (n(p) - 0.5) * 0.9 + (n(p * 3.1) - 0.5) * 0.5;
    float a = (1.0 - smoothstep(0.42, 0.6, e)) * (1.0 - smoothstep(0.8, 1.0, length(vUv))) * vCol.a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(1.0), vCol.rgb, a), 1.0);
  }
`;

/** What flies when a body is struck. */
export type Flesh = 'ash' | 'blood' | 'cinder' | 'wood';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const v = new THREE.Vector3();

export class Fx {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly n: number;
  private next = 0;
  private until = 0;
  private readonly bits: THREE.Mesh;
  private readonly at: THREE.InstancedBufferAttribute[];
  private readonly stains: THREE.Mesh;
  private readonly lies: THREE.InstancedBufferAttribute[];
  private nextStain = 0;
  private stainUntil = 0;

  /** `share`: how much of everything to throw (less on slow phones). */
  constructor(private share: number) {
    this.n = Math.round(640 * share);
    const quad = new THREE.PlaneGeometry(1, 1);
    const batch = (n: number, items: [string, number][], mat: THREE.ShaderMaterial): [THREE.Mesh, THREE.InstancedBufferAttribute[]] => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index;
      g.setAttribute('position', quad.attributes.position);
      g.instanceCount = n;
      const attrs = items.map(([name, size]) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size).fill(-999), size);
        a.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(name, a);
        return a;
      });
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      this.group.add(m);
      return [m, attrs];
    };
    [this.stains, this.lies] = batch(
      40,
      [['aAt', 4], ['aLie', 4], ['aCol', 3]],
      new THREE.ShaderMaterial({
        vertexShader: stainVert, fragmentShader: stainFrag, uniforms: { uTime: this.time },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }),
    );
    this.stains.renderOrder = 1;
    [this.bits, this.at] = batch(
      this.n,
      [['aFrom', 4], ['aVel', 4], ['aLook', 4], ['aCol', 4]],
      new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: frag, uniforms: { uTime: this.time, uPuff: { value: smokePuff(128) } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.bits.renderOrder = 5;
  }

  update(dt: number) {
    this.time.value += dt;
    this.bits.visible = this.time.value < this.until;
    this.stains.visible = this.time.value < this.stainUntil;
  }

  private bit(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, floor: number, col: readonly number[], weight: number) {
    const i = this.next * 4;
    this.next = (this.next + 1) % this.n;
    const [f, s, l, c] = this.at;
    (f.array as Float32Array).set([x, y, z, this.time.value], i);
    (s.array as Float32Array).set([vx, vy, vz, life], i);
    (l.array as Float32Array).set([size, kind, Math.random(), floor], i);
    (c.array as Float32Array).set([col[0], col[1], col[2], weight], i);
    for (const a of this.at) a.needsUpdate = true;
    this.until = Math.max(this.until, this.time.value + life);
  }

  private count(n: number) {
    const k = n * this.share;
    return Math.floor(k) + (Math.random() < k % 1 ? 1 : 0);
  }

  /** Steel on steel. `dir`: which way they fly, for the most part. */
  sparks(at: THREE.Vector3, dir: THREE.Vector3, n: number, power = 1) {
    const floor = heightAt(at.x, at.z);
    for (let i = this.count(n); i > 0; i--) {
      const s = rand(2, 8) * power;
      v.set(rand(-1, 1), rand(-0.5, 1), rand(-1, 1)).normalize().multiplyScalar(0.75).add(dir).multiplyScalar(s);
      const b = rand(3, 9);
      this.bit(SPARK, at.x, at.y, at.z, v.x, v.y, v.z, rand(0.18, 0.6), rand(0.008, 0.017), floor, [b, b, b], 9);
    }
  }

  flash(at: THREE.Vector3, size: number, strength = 1) {
    this.bit(FLASH, at.x, at.y, at.z, 0, 0, 0, 0.13, size, -99, [6 * strength, 4.4 * strength, 2.8 * strength], 0);
  }

  embers(at: THREE.Vector3, dir: THREE.Vector3, n: number, spread = 1, life = 1.6) {
    const floor = heightAt(at.x, at.z);
    for (let i = this.count(n); i > 0; i--) {
      const b = rand(1.6, 4.5);
      this.bit(EMBER, at.x + rand(-0.15, 0.15), at.y + rand(-0.2, 0.2), at.z + rand(-0.15, 0.15),
        dir.x * rand(0.5, 2.5) + rand(-1, 1) * spread, dir.y + rand(0, 1.4) * spread, dir.z * rand(0.5, 2.5) + rand(-1, 1) * spread,
        rand(0.4, 1) * life, rand(0.03, 0.075), floor, [b, b * 0.17, b * 0.012], -0.35);
    }
  }

  /** Dust off the ground (or ash off a body): `out` pushes it away on all sides. */
  dust(at: THREE.Vector3, n: number, size: number, out = 0.8, col: readonly number[] = DUST, up = 0.35) {
    const floor = heightAt(at.x, at.z);
    const k = Math.max(1, this.count(n));
    const turn = Math.random() * 7;
    for (let i = 0; i < k; i++) {
      const a = turn + (i / k) * Math.PI * 2;
      const s = out * rand(0.5, 1.2);
      const b = rand(0.8, 1.15);
      this.bit(PUFF, at.x + Math.sin(a) * size * 0.25, at.y + size * 0.2, at.z + Math.cos(a) * size * 0.25,
        Math.sin(a) * s + 0.15, rand(0.4, 1) * up, Math.cos(a) * s, rand(0.7, 1.5), size * rand(0.7, 1.2), floor, [col[0] * b, col[1] * b, col[2] * b], -0.08);
    }
  }

  private chips(at: THREE.Vector3, dir: THREE.Vector3, n: number, size: number, col: readonly number[]) {
    const floor = heightAt(at.x, at.z);
    for (let i = this.count(n); i > 0; i--) {
      const b = rand(0.5, 1.2);
      this.bit(CHIP, at.x, at.y, at.z, dir.x * rand(0.5, 3.5) + rand(-1.2, 1.2), rand(0.2, 2.8), dir.z * rand(0.5, 3.5) + rand(-1.2, 1.2),
        rand(0.6, 1.3), size * rand(0.5, 1.3), floor, [col[0] * b, col[1] * b, col[2] * b], 9);
    }
  }

  splinters(at: THREE.Vector3, dir: THREE.Vector3, n: number) {
    this.chips(at, dir, n, 0.045, WOOD);
  }

  /** A blow that lands. `dir`: the way the blade was going; `hard`: 0.5 a light cut, 1 a heavy one, 1.6 a deep one. */
  wound(flesh: Flesh, at: THREE.Vector3, dir: THREE.Vector3, hard: number) {
    if (flesh === 'wood') {
      this.splinters(at, dir, 10 * hard);
      this.dust(at, 2, 0.35, 0.4, STRAW);
    } else if (flesh === 'ash') {
      // Dry as he is, he comes away in flakes and dust.
      this.chips(at, dir, 24 * hard, 0.045, BONE);
      this.dust(at, 4 + 4 * hard, 0.5 + 0.2 * hard, 0.9, ASH, 0.25);
      this.stain(at.x + dir.x * 0.5, at.z + dir.z * 0.5, 0.45 * hard, SOOT);
    } else if (flesh === 'cinder') {
      this.embers(at, dir, 12 + 34 * hard, 1.5, 1.3);
      this.sparks(at, dir, 8 * hard, 0.7);
      this.dust(at, 2 * hard, 0.45, 0.5, SMOKE, 0.7);
    } else {
      const floor = heightAt(at.x, at.z);
      for (let i = this.count(12 + 30 * hard); i > 0; i--) {
        const s = rand(0.6, 4.2);
        this.bit(DROP, at.x, at.y, at.z, dir.x * s + rand(-0.8, 0.8), dir.y * s + rand(-0.3, 1.9), dir.z * s + rand(-0.8, 0.8),
          rand(0.5, 0.95), rand(0.013, 0.036), floor, BLOOD, 9);
      }
      // A breath of red mist, gone at once.
      this.dust(at, 4, 0.42 * Math.sqrt(hard), 0.6, MIST, 0.1);
      this.stain(at.x + dir.x * 0.8, at.z + dir.z * 0.8, 0.2 + 0.25 * hard, STAIN);
    }
  }

  stain(x: number, z: number, size: number, col: readonly number[]) {
    const i = this.nextStain;
    this.nextStain = (i + 1) % 40;
    const y = heightAt(x, z);
    const [a, l, c] = this.lies;
    (a.array as Float32Array).set([x, y, z, this.time.value], i * 4);
    (l.array as Float32Array).set([(heightAt(x + 0.3, z) - y) / 0.3, (heightAt(x, z + 0.3) - y) / 0.3, size * 2, Math.random()], i * 4);
    (c.array as Float32Array).set(col, i * 3);
    for (const t of this.lies) t.needsUpdate = true;
    this.stainUntil = this.time.value + 20;
  }
}

const DUST = [0.36, 0.23, 0.14];
const ASH = [0.4, 0.29, 0.2];
const SMOKE = [0.06, 0.05, 0.045];
const STRAW = [0.34, 0.27, 0.16];
const WOOD = [0.2, 0.125, 0.07];
const BONE = [0.2, 0.15, 0.1];
const BLOOD = [0.13, 0.008, 0.006];
const MIST = [0.13, 0.02, 0.016];
const STAIN = [0.46, 0.17, 0.14];
const SOOT = [0.55, 0.53, 0.5];

// ------------------------------------------------------------- blades

/** How a blade's streak looks: colour at the edge, and how long it hangs (seconds). */
export interface Streak {
  col: readonly [number, number, number];
  last: number;
  /** Where along the weapon it begins (0 hilt, 1 tip). */
  from: number;
}
export const STREAKS = {
  hero: { col: [0.3, 0.32, 0.36], last: 0.11, from: 0.5 },
  sword: { col: [0.17, 0.14, 0.1], last: 0.1, from: 0.5 },
  mace: { col: [0.12, 0.11, 0.1], last: 0.09, from: 0.6 },
  steel: { col: [0.2, 0.19, 0.17], last: 0.1, from: 0.5 },
  fire: { col: [1.3, 0.3, 0.04], last: 0.2, from: 0.35 },
} satisfies Record<string, Streak>;

const KEPT = 12;
const FINE = 3; // steps drawn between two frames, so that the arc is round
const COLS = (KEPT - 1) * FINE + 1;

/** The streaks of all blades at once, up to `lanes` of them. */
export class Streaks {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private look: Float32Array;
  private lanes: { who: object | null; s: Streak; at: { a: THREE.Vector3; b: THREE.Vector3; age: number }[] }[];

  constructor(lanes = 5) {
    this.lanes = Array.from({ length: lanes }, () => ({ who: null, s: STREAKS.hero, at: [] }));
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(lanes * COLS * 6);
    this.look = new Float32Array(lanes * COLS * 8);
    const idx: number[] = [];
    for (let l = 0; l < lanes; l++)
      for (let i = 0; i < COLS - 1; i++) {
        const a = (l * COLS + i) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          attribute vec4 aLook; // colour (faded), across
          varying vec4 vLook;
          void main() { vLook = aLook; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec4 vLook;
          float h(float x) { return fract(sin(x * 91.7) * 4375.5); }
          void main() {
            // Bright along the edge the tip draws, with fine lines behind it.
            float w = vLook.w;
            float x = w * 26.0;
            float line = mix(h(floor(x)), h(floor(x) + 1.0), smoothstep(0.0, 1.0, fract(x)));
            float a = pow(w, 3.0) * (0.55 + 0.65 * line) * (1.0 - smoothstep(0.96, 1.0, w));
            gl_FragColor = vec4(vLook.rgb * a, 0.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  /** Every frame, before the blades are added. */
  age(dt: number) {
    for (const l of this.lanes) {
      for (const s of l.at) s.age += dt;
      while (l.at.length && l.at[l.at.length - 1].age > l.s.last) l.at.pop();
      if (!l.at.length) l.who = null;
    }
  }

  /** `who`'s blade is cutting: here it is now. */
  add(who: object, s: Streak, a: THREE.Vector3, b: THREE.Vector3) {
    const l = this.lanes.find((x) => x.who === who) ?? this.lanes.find((x) => !x.who);
    if (!l) return;
    l.who = who;
    l.s = s;
    const e = l.at.length >= KEPT ? l.at.pop()! : { a: new THREE.Vector3(), b: new THREE.Vector3(), age: 0 };
    e.a.lerpVectors(a, b, s.from);
    e.b.copy(b);
    e.age = 0;
    l.at.unshift(e);
  }

  /** Every frame, after. */
  draw() {
    let any = false;
    this.lanes.forEach((l, li) => {
      const n = l.at.length;
      const base = li * COLS;
      if (n < 2) {
        this.look.fill(0, base * 8, (base + COLS) * 8);
        this.pos.fill(0, base * 6, (base + COLS) * 6);
        return;
      }
      any = true;
      const at = (i: number) => l.at[Math.min(n - 1, Math.max(0, i))];
      for (let c = 0; c < COLS; c++) {
        const u = Math.min(n - 1, c / FINE);
        const i = Math.min(n - 2, Math.floor(u));
        const t = u - i;
        const [p, q, r, s] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const age = q.age + (r.age - q.age) * t;
        const f = c / FINE > n - 1 ? 0 : Math.max(0, 1 - age / l.s.last) ** 1.5;
        for (const [k, key] of [[0, 'a'], [1, 'b']] as const) {
          const o = (base + c) * 6 + k * 3;
          (['x', 'y', 'z'] as const).forEach((ax, d) => {
            this.pos[o + d] = curve(p[key][ax], q[key][ax], r[key][ax], s[key][ax], t);
          });
          this.look.set([l.s.col[0] * f, l.s.col[1] * f, l.s.col[2] * f, k], (base + c) * 8 + k * 4);
        }
      }
    });
    this.mesh.visible = any;
    if (!any) return;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aLook.needsUpdate = true;
  }
}

/** A smooth way through q and r (Catmull-Rom). */
function curve(p: number, q: number, r: number, s: number, t: number) {
  return q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
}

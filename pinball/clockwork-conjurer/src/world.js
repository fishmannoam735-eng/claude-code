// The 3D world: tilted table group, cabinet, playfield, toys, ball, lights.
// Table space: x across, y up the table, h above the playfield (mm). In the table
// group that is (x, h, -y); the group is tilted 6.5° so the far end is higher.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as L from './layout.js';
import { Path } from './physics.js';
import { FX } from './fx.js';
import * as T from './textures.js';
import * as S from './surfaces.js';
import { loadModel } from './models.js';
import rosetteUrl from './derby/art/rosette.webp';
import { POTION_COLOURS, HEART_HOP, LANTERN_OF } from './story.js';

const R = L.BALL_R;
// Cinder is drawn this much broader side to side than the model (applied after his rig, so his head
// keeps its shape when it turns); cinderPoint and cinderAim use the same factor
const CINDER_WIDE = 1.4;
export const V = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

// 2D table shape -> extruded geometry standing on h = h0, height `depth`.
function extrude(pts, depth, h0 = 0, bevel = 0) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 12 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, h0, 0);
  return g;
}
function shapeGeo(pts, h = 0) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))));
  g.rotateX(-Math.PI / 2); g.translate(0, h, 0);
  return g;
}
// A gear outline: teeth with sloped flanks and rounded tips on a smooth root circle.
// spokes: n windows cut between a rim and a hub (spokes = n bars of width sw); hole: the axle bore
function gearShape(rOut, rIn, teeth, hole = 0, spokes = 0, sw = 0) {
  const s = new THREE.Shape(), st = (Math.PI * 2) / teeth, rm = rIn + (rOut - rIn) * 0.55;
  const prof = [[0, rIn], [0.06, rIn], [0.14, rm], [0.19, rOut * 0.985 + rIn * 0.015], [0.25, rOut], [0.31, rOut * 0.985 + rIn * 0.015], [0.36, rm], [0.44, rIn], [0.62, rIn * 1.0], [0.81, rIn]];
  for (let k = 0; k < teeth; k++) for (const [f, r] of prof) {
    const a = (k + f) * st, x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (k === 0 && f === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  if (spokes) {
    const rRim = rIn - Math.max(2, (rOut - rIn) * 0.9), rHub = Math.max(hole + 3, rIn * 0.3), w = sw || rIn * 0.12;
    for (let k = 0; k < spokes; k++) {
      const a0 = (k / spokes) * Math.PI * 2, a1 = ((k + 1) / spokes) * Math.PI * 2;
      const h = new THREE.Path(), n = 10;
      const o0 = a0 + w / 2 / rRim, o1 = a1 - w / 2 / rRim, i0 = a0 + w / 2 / rHub, i1 = a1 - w / 2 / rHub;
      if (o1 <= o0 || i1 <= i0) continue;
      for (let i = 0; i <= n; i++) { const a = o0 + (o1 - o0) * (i / n); (i ? h.lineTo : h.moveTo).call(h, Math.cos(a) * rRim, Math.sin(a) * rRim); }
      for (let i = 0; i <= n; i++) { const a = i1 - (i1 - i0) * (i / n); h.lineTo(Math.cos(a) * rHub, Math.sin(a) * rHub); }
      h.closePath(); s.holes.push(h);
    }
  }
  if (hole) { const h = new THREE.Path(); h.absarc(0, 0, hole, 0, Math.PI * 2, true); s.holes.push(h); }
  return s;
}
// extruded gear in its own XY plane, 0..depth along +z, with softened (bevelled) edges
function gearExtrude(shape, depth) {
  const bt = Math.min(depth * 0.22, 1.6), bs = Math.min(bt, 0.9);
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.2, depth - bt * 2), bevelEnabled: true, bevelThickness: bt, bevelSize: bs, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, bt);
  return g;
}
// a finished gear (XY plane, facing +z): spoked wheel, raised hub with bolts, axle cap
function fancyGear(M, r, teeth, depth, mat, spokes = 5) {
  const g = new THREE.Group(), tooth = Math.max(3, r * 0.14), rIn = r - tooth, hub = Math.max(4, r * 0.26);
  g.add(new THREE.Mesh(gearExtrude(gearShape(r, rIn, teeth, 0, r > 18 ? spokes : 0), depth), mat));
  const boss = new THREE.CylinderGeometry(hub, hub * 1.08, depth + 3, 24); boss.rotateX(Math.PI / 2); boss.translate(0, 0, (depth + 3) / 2);
  g.add(new THREE.Mesh(boss, mat));
  const cap = new THREE.CylinderGeometry(hub * 0.42, hub * 0.42, 2, 16); cap.rotateX(Math.PI / 2); cap.translate(0, 0, depth + 3.5);
  g.add(new THREE.Mesh(cap, M.chrome));
  const nb = r > 30 ? 6 : 4;
  for (let k = 0; k < nb; k++) {
    const a = (k / nb) * Math.PI * 2 + 0.3, bolt = new THREE.CylinderGeometry(hub * 0.12, hub * 0.12, 1.4, 6);
    bolt.rotateX(Math.PI / 2); bolt.translate(Math.cos(a) * hub * 0.72, Math.sin(a) * hub * 0.72, depth + 3.4);
    g.add(new THREE.Mesh(bolt, M.chrome));
  }
  if (r <= 18) for (let k = 0; k < 4; k++) {   // small gears: round lightening holes instead of spokes (painted dark)
    const a = (k / 4) * Math.PI * 2 + 0.785, d = new THREE.CircleGeometry(rIn * 0.2, 12); d.translate(Math.cos(a) * rIn * 0.6, Math.sin(a) * rIn * 0.6, depth + 0.05);
    g.add(new THREE.Mesh(d, M.hole));
  }
  return g;
}
// flat gear lying on the table (h0 .. h0+depth)
function gearGeo(rOut, rIn, teeth, depth, hole = 0) {
  const g = gearExtrude(gearShape(rOut, rIn, teeth, hole), depth);
  g.rotateX(-Math.PI / 2);
  return g;
}
// Polyline wall: boxes + joint cylinders, merged.
function wallGeo(pts, r, h, h0 = 0) {
  const parts = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const g = new THREE.BoxGeometry(len, h, 2 * r);
    g.rotateY(Math.atan2(by - ay, bx - ax));
    g.translate((ax + bx) / 2, h0 + h / 2, -(ay + by) / 2);
    parts.push(g);
  }
  for (const [x, y] of pts) { const c = new THREE.CylinderGeometry(r, r, h, 12); c.translate(x, h0 + h / 2, -y); parts.push(c); }
  for (const p of parts) { if (p.index) continue; }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
}
// Tapered capsule along +x (pivot at origin), in local 2D -> extruded.
function capsuleShape(len, r0, r1, n = 16) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + (i / n) * Math.PI; pts.push([Math.cos(a) * r0, Math.sin(a) * r0]); }
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; pts.push([len + Math.cos(a) * r1, Math.sin(a) * r1]); }
  return pts;
}
function tubeAlong(pts3, radius, seg = 120, radial = 12) {
  const curve = new THREE.CatmullRomCurve3(pts3);
  return new THREE.TubeGeometry(curve, seg, radius, radial, false);
}

// Cinder's mouth. His mesh is one closed skin, so the jaw is cut free along the line of his lips
// (line = ax, az, bx, bz in his own frame: x along him, head at -1, z up; see rigDragon):
// triangles across the line are split, so each lip gets a clean edge. aJaw is 1 on the jaw. In front of
// B (the corner of the mouth) the cut is clean; behind it the skin of the throat stretches smoothly.
// Behind the lips a mouth is built (aMouth = 1): a palate, a floor with a tongue and two cheeks,
// shut flat inside his head; when the jaw turns down the cheeks open as a wedge from the corners.
function cutJaw(g, line) {
  const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, I = g.index ? g.index.array : null;
  const ax = line.x, az = line.y, bx = line.z, bz = line.w, dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  const below = (x, z) => -(dx * (z - az) - dz * (x - ax)) / len;   // > 0 under the lips (z here is his z)
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const weight = (q, side) => {
    const x = q[0], z = -q[2], fade = ss(0.12, 0.2, z);
    if (x <= bx) return side * fade;
    const s = below(x, z);
    return (1 - ss(bx, bx + 0.15, x)) * Math.min(1, Math.max(0, s / (0.4 * (x - bx) + 1e-4))) * fade;
  };
  const pos = [], nor = [], uv = [], jaw = [], mouth = [];
  const put = (q, w, m = 0) => { pos.push(q[0], q[1], q[2]); nor.push(q[3], q[4], q[5]); uv.push(q[6], q[7]); jaw.push(w); mouth.push(m); };
  const vtx = (i) => [P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), T.getX(i), T.getY(i)];
  const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  const tris = I ? I.length : P.count;
  for (let t = 0; t < tris; t += 3) {
    const v = [0, 1, 2].map((k) => vtx(I ? I[t + k] : t + k));
    const s = v.map((q) => below(q[0], -q[2]));
    const side = s.map((a) => (a > 0 ? 1 : 0));
    const cut = v.some((q) => q[0] <= bx) && v.every((q) => -q[2] > 0.15) && side[0] + side[1] + side[2] !== 0 && side[0] + side[1] + side[2] !== 3;
    if (!cut) { v.forEach((q, k) => put(q, weight(q, side[k]))); continue; }
    const k = side[0] === side[1] ? 2 : side[0] === side[2] ? 1 : 0;   // the vertex alone on its side
    const k1 = (k + 1) % 3, k2 = (k + 2) % 3;
    const e1 = mix(v[k], v[k1], s[k] / (s[k] - s[k1])), e2 = mix(v[k], v[k2], s[k] / (s[k] - s[k2]));
    const a = side[k], o = 1 - a;
    put(v[k], weight(v[k], a)); put(e1, weight(e1, a)); put(e2, weight(e2, a));
    put(e1, weight(e1, o)); put(v[k1], weight(v[k1], o)); put(v[k2], weight(v[k2], o));
    put(e1, weight(e1, o)); put(v[k2], weight(v[k2], o)); put(e2, weight(e2, o));
  }
  // the width of his mouth along the line, from the skin near it
  const M = 14, lineZ = (x) => az + dz * (x - ax) / dx, xs = [], mid = [], half = [];
  for (let i = 0; i < M; i++) {
    const x = ax + 0.008 + (bx - ax - 0.008) * i / (M - 1);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < P.count; j++) {
      const px = P.getX(j), pz = -P.getZ(j);
      if (Math.abs(px - x) < 0.02 && Math.abs(below(px, pz)) < 0.03) { const y = P.getY(j) + 0.26; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    }
    xs.push(x); mid.push(hi > lo ? (lo + hi) / 2 : 0); half.push(hi > lo ? (hi - lo) / 2 : 0);
  }
  for (let i = 1; i < M; i++) if (!half[i]) { half[i] = half[i - 1]; mid[i] = mid[i - 1]; }
  for (let i = M - 2; i >= 0; i--) if (!half[i]) { half[i] = half[i + 1]; mid[i] = mid[i + 1]; }
  const hw = half.map((h, i) => 0.78 * (i ? (half[i - 1] + h * 2 + (half[i + 1] ?? h)) / 4 : h));
  // a point of the mouth (his frame) and its facing, into the geometry's frame
  const G = (x, y, z, n) => [x, y - 0.26, -z, n[0], n[1], -n[2], 0, 0];
  const J = [-1, -0.6, -0.25, 0, 0.25, 0.6, 1];
  const quad = (a, b, c, d, wa, wb, wc, wd, n, m) => {   // a b c d around, facing n (his frame); m: 1 palate, 2 floor, 3 cheek
    const tri = (p, q, r, wp, wq, wr) => {
      const e = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], f = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const cr = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const flip = cr[0] * p[3] + cr[1] * p[4] + cr[2] * p[5] < 0, l = Math.hypot(...cr) * (flip ? -1 : 1) || 1;
      const fn = (v) => [v[0], v[1], v[2], cr[0] / l, cr[1] / l, cr[2] / l, 0, 0];
      if (flip) { put(fn(p), wp, m); put(fn(r), wr, m); put(fn(q), wq, m); } else { put(fn(p), wp, m); put(fn(q), wq, m); put(fn(r), wr, m); }
    };
    tri(a, b, c, wa, wb, wc); tri(a, c, d, wa, wc, wd);
  };
  // the palate domes up into his head, the floor sinks into the jaw as a trough with the tongue in it
  const front = (e) => Math.min(1, (1 - e.taper) * 4);
  const roofZ = (u, e) => e.z + 0.002 + 0.012 * (1 - u * u) * front(e);
  const floorZ = (u, e) => e.z - 0.002 - (0.014 * (1 - u * u) - 0.007 * Math.max(0, 1 - (u / 0.55) ** 2)) * front(e);
  for (let i = 0; i < M - 1; i++) {
    const ends = [i, i + 1].map((m) => ({ x: xs[m], z: lineZ(xs[m]), y0: mid[m], h: hw[m], taper: 1 - m / (M - 1) }));
    for (let j = 0; j < J.length - 1; j++) {
      const roof = ends.map((e) => [J[j], J[j + 1]].map((u) => G(e.x, e.y0 + u * e.h, roofZ(u, e), [0, 0, -1])));
      quad(roof[0][0], roof[1][0], roof[1][1], roof[0][1], 0, 0, 0, 0, [0, 0, -1], 1);
      const floor = ends.map((e) => [J[j], J[j + 1]].map((u) => G(e.x, e.y0 + u * e.h, floorZ(u, e), [0, 0, 1])));
      quad(floor[0][0], floor[1][0], floor[1][1], floor[0][1], 1, 1, 1, 1, [0, 0, 1], 2);
    }
    for (const sd of [-1, 1]) {   // the cheeks: top on the palate, bottom on the jaw
      const n = [0, -sd, 0], w = ends.map((e) => [G(e.x, e.y0 + sd * e.h, e.z + 0.002, n), G(e.x, e.y0 + sd * e.h, e.z - 0.002, n)]);
      quad(w[0][0], w[1][0], w[1][1], w[0][1], 0, 0, 1, 1, n, 3);
    }
  }
  // the throat: the back of the mouth between palate and floor, where the furnace glows
  const e = { x: xs[M - 1], z: lineZ(xs[M - 1]), y0: mid[M - 1], h: hw[M - 1], taper: 0 };
  for (let j = 0; j < J.length - 1; j++) {
    const [u0, u1] = [J[j], J[j + 1]], n = [-1, 0, 0];
    quad(G(e.x, e.y0 + u0 * e.h, roofZ(u0, e), n), G(e.x, e.y0 + u1 * e.h, roofZ(u1, e), n),
      G(e.x, e.y0 + u1 * e.h, floorZ(u1, e), n), G(e.x, e.y0 + u0 * e.h, floorZ(u0, e), n), 0, 0, 1, 1, n, 4);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('aJaw', new THREE.Float32BufferAttribute(jaw, 1));
  out.setAttribute('aMouth', new THREE.Float32BufferAttribute(mouth, 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

export class World {
  constructor(renderer, table, opts = {}) {
    this.renderer = renderer;
    this.t = table;
    this.time = 0;
    this.dim = 1; this.blackout = 0;
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x0b0705);
    scene.fog = new THREE.Fog(0x0b0705, 2600, 5200);

    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.3;   // a dark room: metal catches the local lights, not a bright studio
    // Stage 4: the Gemini workshop panorama replaces the studio room in every reflection
    S.workshopEnvironment(renderer, (env) => { scene.environment = env; this.M.glass.envMap = env; this.envBase = 1.6; });

    // ----------------------------------------------------- materials
    const M = (this.M = {});
    const brassT = S.MAT.brass(), copperT = S.MAT.copper(), walnutT = S.MAT.walnut(), ironT = S.MAT.iron();
    M.brass = S.triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.34 }), brassT, { scale: 90, bump: 0.5, rough: [1.1, 0.8], tint: 1.25 });
    M.brassDark = S.triplanar(new THREE.MeshStandardMaterial({ color: 0xc8b8a0, metalness: 1, roughness: 0.45 }), brassT, { scale: 70, bump: 0.6, tint: 0.8 });
    M.copper = S.triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.36 }), copperT, { scale: 110, bump: 1.1, tint: 1.2 });
    M.iron = S.triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.8, roughness: 0.6 }), ironT, { scale: 100, bump: 1.2, rough: [1.1, 0.75], tint: 1.1 });
    M.chrome = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, metalness: 1, roughness: 0.07 });
    M.steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.25 });
    M.rubber = new THREE.MeshStandardMaterial({ color: 0x24201e, roughness: 0.62 });   // black rubber
    M.blackRubber = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7 });
    const wood = T.woodTexture('#6b3d1b', '#2e190b', 512, 512, 3); wood.repeat.set(0.004, 0.004);
    const oakT = T.woodTexture('#b37a43', '#2e190b', 256, 256, 9); oakT.repeat.set(0.02, 0.02);
    M.oak = S.triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), walnutT, { scale: 260, bump: 0.25, rough: [1, 0.9], tint: 1.3 }); void oakT;
    const woodBox = T.woodTexture('#6b3d1b', '#2e190b', 512, 512, 4); woodBox.repeat.set(1, 3);
    // dark polished walnut cabinet (grain runs along the table)
    const walnut = (tint, rough) => S.triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough }), walnutT, { scale: 420, bump: 0.25, rough: [1.05, 0.85], tint });
    M.cabinet = walnut(0.95, 0.42); M.cabinetEx = walnut(0.95, 0.42); M.cabinetDark = walnut(0.45, 0.5); void wood; void woodBox;
    // cover glass: black + additive, so only faint reflections (ghosting) show
    M.glass = new THREE.MeshBasicMaterial({ color: 0x000000, envMap: scene.environment, combine: THREE.MixOperation, reflectivity: 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    M.glassTube = new THREE.MeshStandardMaterial({ color: 0x86a8c4, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.25 });
    M.hole = new THREE.MeshBasicMaterial({ color: 0x050302 });

    // ----------------------------------------------------- table group
    const tg = (this.tg = new THREE.Group());
    tg.rotation.x = (L.TILT_DEG * Math.PI) / 180;
    scene.add(tg);
    this.fx = new FX(tg, T.softDot());

    this.buildLights();
    this.buildCabinet();
    this.buildLanterns();
    this.buildPlayfield();
    this.buildWalls();
    this.buildToys();
    this.buildFlippers();
    this.buildRamp();
    this.buildAnnex();
    this.buildBackbox();
    this.buildInserts();
    this.buildBeacons();
    this.buildSigils();
    this.buildWake();
    this.buildBall();
    this.loadModels();

    // shadows: cast from toys + ball, received by the playfield/deck
    tg.traverse((o) => { if (o.isMesh && !o.userData.noShadow && !o.material.transparent) { o.castShadow = true; } });
    this.playfield.receiveShadow = true; this.playfield.castShadow = false;
    this.deckBoard.receiveShadow = true;
  }

  // -------------------------------------------------------------- lights (8: hemi, moon, reactor, nest, annex, 2 lamps, ball)
  buildLights() {
    const s = this.scene, tg = this.tg;
    // A dark room lit by lamps: dim moonlit fill outside, warm lamp pools on the playfield.
    // (Scene units are mm, so lights use decay 1; decay 2 would need huge numbers.)
    this.hemi = new THREE.HemisphereLight(0x9aa4d8, 0x2a1c18, 0.6);
    s.add(this.hemi);
    const key = (this.key = new THREE.DirectionalLight(0xcfc4ee, 1.3));   // moonlight
    key.position.set(-120, 1500, 420);   // over the player's shoulder: no clearcoat hotspot in view
    key.target.position.set(262, 0, -480);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera; sc.left = -700; sc.right = 700; sc.top = 700; sc.bottom = -700; sc.near = 200; sc.far = 3500;
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.6;
    tg.add(key); tg.add(key.target);
    this.reactorLight = new THREE.PointLight(0x66ccff, 140, 460, 1); this.reactorLight.position.copy(V(L.REACTOR.x, L.REACTOR.y, 70)); tg.add(this.reactorLight);
    this.nestLight = new THREE.PointLight(0xa080ff, 120, 380, 1); this.nestLight.position.copy(V(360, 765, 90)); tg.add(this.nestLight);
    this.annexLight = new THREE.PointLight(0xffb060, 170, 520, 1); this.annexLight.position.copy(V(-90, 640, 200)); tg.add(this.annexLight);
    // two hanging lamps high above the player's end of the table, out of view: soft warm
    // pools over the lower and upper playfield, the edges falling off into the dark room.
    // Placed so their mirror spot on the glossy playfield lands below the screen in both
    // the landscape and the (much higher) portrait camera.
    const lamp = (y, h, ty) => {
      const l = new THREE.SpotLight(0xffd6a0, 0, 2600, 0.42, 0.8, 1);
      l.position.copy(V(262, y, h)); l.target.position.copy(V(262, ty, 0));
      tg.add(l); tg.add(l.target); return l;
    };
    this.lampLow = lamp(-60, 1000, 250); this.lampHigh = lamp(150, 1100, 660);
    this.lampLow.castShadow = true;   // the ball's lamp shadow where it is played
    this.lampLow.shadow.mapSize.set(1024, 1024); this.lampLow.shadow.camera.near = 500; this.lampLow.shadow.camera.far = 1900;
    this.lampLow.shadow.bias = -0.0005; this.lampLow.shadow.normalBias = 0.6;
    // the ball's own light: off in twilight, it carries the ball through the dark scenes
    this.ballLight = new THREE.PointLight(0xcfe2ff, 0, 260, 1); tg.add(this.ballLight);
  }

  // brass lanterns on the side rails: the visible source of the warm lamp light
  buildLanterns() {
    const M = this.M, tg = this.tg;
    // (each lantern has its own glass, flame and glow: chapter II lights them one at a time)
    this.lanternMats = []; this.lanternFlames = []; this.lanternGlows = []; this.lanternKs = [1, 1, 1]; this.lanternPop = [0, 0, 0];
    this.lanternPos = []; this.lanternGroups = [];
    for (const [x, y, h] of [[-19, 250, 34], [544, 250, 44], [544, 700, 44]]) {
      const glassM = new THREE.MeshStandardMaterial({ color: 0x2a1606, emissive: 0xffa848, emissiveIntensity: 2.2, roughness: 0.3 });
      const flameM = new THREE.MeshBasicMaterial({ color: 0xfff0c0 });
      this.lanternMats.push(glassM); this.lanternFlames.push(flameM); this.lanternGlows.push({ value: 1 });
      const g = new THREE.Group(); g.position.copy(V(x, y, h)); tg.add(g); this.lanternPos.push(V(x, y, h + 55)); this.lanternGroups.push(g);
      const add = (geo, m, py) => { const o = new THREE.Mesh(geo, m); o.position.y = py; g.add(o); return o; };
      add(new THREE.CylinderGeometry(7, 8, 3, 16), M.brassDark, 1.5);           // foot
      add(new THREE.CylinderGeometry(2.2, 2.8, 40, 10), M.brassDark, 22);       // post
      add(new THREE.CylinderGeometry(9, 9, 2.5, 6), M.brass, 43);               // lantern floor
      add(new THREE.CylinderGeometry(6.6, 6.6, 20, 6), glassM, 55);             // glowing glass
      add(new THREE.SphereGeometry(2.2, 10, 8), flameM, 52).scale.y = 1.6;      // flame
      for (let i = 0; i < 6; i++) {                                              // cage bars
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const bar = add(new THREE.BoxGeometry(1.3, 22, 1.3), M.brass, 55); bar.position.x = Math.cos(a) * 7.6; bar.position.z = Math.sin(a) * 7.6;
      }
      add(new THREE.CylinderGeometry(9.5, 9.5, 2, 6), M.brass, 66);             // roof rim
      add(new THREE.ConeGeometry(9, 9, 6), M.brass, 71.5);                      // roof
      add(new THREE.TorusGeometry(2.6, 0.8, 6, 12), M.brass, 78.5);             // ring
      g.traverse((o) => { if (o.isMesh) o.userData.noShadow = true; });
    }
  }

  // -------------------------------------------------------------- cabinet
  buildCabinet() {
    const tg = this.tg, M = this.M;
    const add = (g, m) => { const o = new THREE.Mesh(g, m); tg.add(o); return o; };
    const box = (x0, x1, y0, y1, h0, h1, m) => { const g = new THREE.BoxGeometry(x1 - x0, h1 - h0, y1 - y0); g.translate((x0 + x1) / 2, (h0 + h1) / 2, -(y0 + y1) / 2); return add(g, m); };
    // body under the playfield
    box(-36, 560, -110, 1000, -170, -2, M.cabinetDark);
    // side rails (low on the left so the annex can pass over)
    box(-36, -2, -110, 1000, -2, 30, M.cabinet);
    box(526, 560, -110, 1000, -2, 40, M.cabinet);
    box(-36, 560, 962, 1000, -2, 64, M.cabinet);
    // brass side-rail caps
    box(-38, -2, -110, 1000, 30, 34, M.brassDark);
    box(526, 562, -110, 1000, 40, 44, M.brassDark);
    // top corners outside the arcs
    add(extrude([[0, 820], ...L.arc(140, 820, 140, 180, 90).slice(1), [0, 962]], 40), M.cabinetEx);
    add(extrude([[524, 962], ...L.arc(384, 820, 140, 90, 0)], 40), M.cabinetEx);
    // front / apron area
    box(-36, 560, -110, -60, -2, 52, M.cabinet);
    const bar = new THREE.CapsuleGeometry(14, 590, 6, 16); bar.rotateZ(Math.PI / 2); bar.translate(262, 62, 84); add(bar, M.chrome);
    // apron: covers the drain (y < 34) between the cabinet walls
    const apron = extrude([[0, -60], [524, -60], [524, 30], [488, 30], [488, 20], [330, 20], [300, 34], [188, 34], [158, 20], [0, 20]], 18);
    add(apron, M.iron);
    add(extrude([[2, 20], [158, 20], [188, 34], [300, 34], [330, 20], [486, 20], [486, 23], [330, 23], [300, 37], [188, 37], [158, 23], [2, 23]], 2, 18), M.brass);
    // plunger: crossbow launcher in the shooter lane
    const pl = (this.plunger = new THREE.Group());
    const rod = new THREE.CylinderGeometry(4, 4, 90, 12); rod.rotateX(Math.PI / 2); rod.translate(0, 0, 45); pl.add(new THREE.Mesh(rod, M.chrome));
    const tip = new THREE.CylinderGeometry(9, 9, 10, 16); tip.rotateX(Math.PI / 2); tip.translate(0, 0, 0); pl.add(new THREE.Mesh(tip, M.blackRubber));
    const knob = new THREE.SphereGeometry(16, 20, 14); knob.translate(0, 0, 150); pl.add(new THREE.Mesh(knob, M.brass));
    const spring = tubeAlong(Array.from({ length: 60 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.9) * 7, Math.sin(i * 0.9) * 7, 10 + i * 1.1)), 1.1, 200, 6);
    this.spring = new THREE.Mesh(spring, M.steel); pl.add(this.spring);
    pl.position.copy(V(L.SHOOTER.x, L.SHOOTER.y - R - 6, R));
    tg.add(pl);
    // crossbow limbs
    const bow = new THREE.TorusGeometry(46, 2.4, 8, 24, Math.PI * 0.7); bow.rotateX(-Math.PI / 2); bow.rotateY(Math.PI * 0.15 + Math.PI / 2);
    const bowM = new THREE.Mesh(bow, M.brassDark); bowM.position.copy(V(L.SHOOTER.x, -20, 34)); tg.add(bowM);
    // kickback "Springwork Boot" piston in the left wall
    const kb = (this.kickback = new THREE.Group());
    const kbr = new THREE.CylinderGeometry(5, 5, 30, 12); kbr.rotateZ(Math.PI / 2); kbr.translate(-8, 0, 0); kb.add(new THREE.Mesh(kbr, M.chrome));
    const boot = new THREE.BoxGeometry(14, 18, 26); boot.translate(6, 0, 0); kb.add(new THREE.Mesh(boot, M.brass));
    kb.position.copy(V(0, 118, 12)); tg.add(kb);
  }

  // -------------------------------------------------------------- playfield
  buildPlayfield() {
    const { map, emissive, uvOf } = T.playfieldTextures();
    this.pfEmissive = emissive;
    const outer = L.WALLS.find((w) => w.name === 'outer').pts;
    const pts = [[0, 0], ...outer.slice(1, -1), [524, 0]];
    const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ShapeGeometry(s, 24);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) { const [u, v] = uvOf(pos.getX(i), pos.getY(i)); uv.setXY(i, u, v); }
    g.rotateX(-Math.PI / 2);
    this.pfMat = new THREE.MeshPhysicalMaterial({ map, color: 0xffffff, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.06 });
    // rune guidance: pulses of light run along the ink path to each lit shot
    const [flowA, flowB] = T.flowTextures();
    this.flowU = { flowA: { value: flowA }, flowB: { value: flowB }, uFlowT: { value: 0 }, uLitA: { value: new THREE.Vector3() }, uLitB: { value: new THREE.Vector3() } };
    this.pfMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.flowU);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D flowA, flowB; uniform float uFlowT; uniform vec3 uLitA, uLitB;\nfloat runePulse(float v, float lit) { if (v < 0.04) return 0.0; float ph = fract(v * 5.0 - uFlowT * 1.1); return lit * smoothstep(0.72, 1.0, ph) * (1.0 - smoothstep(0.93, 1.0, v)); }')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 fa = texture2D(flowA, vEmissiveMapUv).rgb, fb = texture2D(flowB, vEmissiveMapUv).rgb;
          float rp = runePulse(fa.r, uLitA.x) + runePulse(fa.g, uLitA.y) + runePulse(fa.b, uLitA.z) + runePulse(fb.r, uLitB.x) + runePulse(fb.g, uLitB.y) + runePulse(fb.b, uLitB.z);
          totalEmissiveRadiance += min(rp, 1.5) * vec3(0.3, 1.0, 1.0) * 2.2;`);
    };
    this.playfield = new THREE.Mesh(g, this.pfMat);
    this.tg.add(this.playfield);
    // glass over the cabinet (faint reflections = POV realism)
    const glass = new THREE.PlaneGeometry(560, 1080); glass.rotateX(-Math.PI / 2); glass.translate(262, 96, -480);
    this.glass = new THREE.Mesh(glass, this.M.glass); this.glass.userData.noShadow = true; this.glass.renderOrder = 10;
    this.tg.add(this.glass);
  }

  buildWalls() {
    const tg = this.tg, M = this.M;
    const byMat = { metal: [], wall: [], cabinet: [] };
    for (const w of L.WALLS) {
      if (w.name === 'outer') continue;
      const g = wallGeo(w.pts, w.r, w.h);
      (w.mat === 'metal' ? byMat.metal : byMat.wall).push(g);
    }
    // outer wall: wooden inner face
    const outer = L.WALLS.find((w) => w.name === 'outer');
    byMat.cabinet.push(wallGeo(outer.pts, 5, 40));
    tg.add(new THREE.Mesh(mergeGeometries(byMat.metal), M.brass));
    tg.add(new THREE.Mesh(mergeGeometries(byMat.wall), M.brassDark));
    tg.add(new THREE.Mesh(mergeGeometries(byMat.cabinet), M.cabinetEx));
    // posts: chrome stem, rubber ring, jewel cap
    const jewel = new THREE.MeshStandardMaterial({ color: 0xff7030, emissive: 0xff5010, emissiveIntensity: 1.2, roughness: 0.2 });
    for (const p of L.POSTS) {
      const g = new THREE.Group(); g.position.copy(V(p.x, p.y));
      const stem = new THREE.CylinderGeometry(p.r * 0.55, p.r * 0.55, 30, 12); stem.translate(0, 15, 0); g.add(new THREE.Mesh(stem, M.chrome));
      const ring = new THREE.TorusGeometry(p.r - 1.5, 3, 8, 20); ring.rotateX(Math.PI / 2); ring.translate(0, 12, 0); g.add(new THREE.Mesh(ring, M.rubber));
      const cap = new THREE.SphereGeometry(p.r * 0.75, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); cap.translate(0, 30, 0); g.add(new THREE.Mesh(cap, jewel));
      tg.add(g);
    }
    // shooter gate wire
    for (const gt of L.GATES) {
      const g = wallGeo([gt.a, gt.b], 1.2, 2, 22); tg.add(new THREE.Mesh(g, M.chrome));
    }
  }

  // -------------------------------------------------------------- toys
  buildToys() {
    const tg = this.tg, M = this.M;
    this.bumpers = [];
    const coilM = new THREE.MeshStandardMaterial({ color: 0xd07a40, metalness: 1, roughness: 0.25 });
    for (const b of L.BUMPERS) {
      const g = new THREE.Group(); g.position.copy(V(b.x, b.y));
      const collar = gearGeo(b.r + 12, b.r + 8, 14, 6, b.r - 2); g.add(new THREE.Mesh(collar, M.brass));
      const skirt = new THREE.CylinderGeometry(b.r, b.r + 3, 10, 28); skirt.translate(0, 5, 0); g.add(new THREE.Mesh(skirt, M.copper));
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; const bolt = new THREE.SphereGeometry(1.8, 8, 6); bolt.translate(Math.cos(a) * (b.r + 9), 6.5, Math.sin(a) * (b.r + 9)); g.add(new THREE.Mesh(bolt, M.chrome)); }
      const helix = []; for (let i = 0; i <= 90; i++) { const a = i * 0.42; helix.push(new THREE.Vector3(Math.cos(a) * (b.r - 4), 12 + i * 0.26, Math.sin(a) * (b.r - 4))); }
      g.add(new THREE.Mesh(tubeAlong(helix, 1.7, 220, 6), coilM));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(b.r + 1, 2.4, 10, 32).rotateX(Math.PI / 2), M.chrome); ring.position.y = 14; g.add(ring);
      const domeM = new THREE.MeshStandardMaterial({ color: 0x8fb8ff, emissive: 0x4a6cff, emissiveIntensity: 0.5, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(b.r - 3, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeM); dome.position.y = 36; dome.userData.noShadow = true; g.add(dome);
      const coreM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x9fd0ff, emissiveIntensity: 1.5 });
      const core = new THREE.Mesh(new THREE.SphereGeometry(6, 12, 10), coreM); core.position.y = 40; g.add(core);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r - 7, b.r - 4, 5, 24), M.brass); cap.position.y = 36 + b.r - 2; g.add(cap);
      const emb = new THREE.Mesh(new THREE.CircleGeometry(b.r - 8, 24).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffffff, emissiveMap: T.glyphTexture(this.bumpers.length, '#bcf'), emissiveIntensity: 1 }));
      emb.position.y = 36 + b.r + 0.7; g.add(emb);
      tg.add(g);
      this.bumpers.push({ id: b.id, g, ring, domeM, coreM, core, emb: emb.material, flash: 0, jolt: new THREE.Vector2(), pos: V(b.x, b.y, 40), r: b.r });
    }

    // Arcane Reactor: brass base, glass orb, plasma core, cage rings; orrery above.
    const r = L.REACTOR, rg = (this.reactor = new THREE.Group()); rg.position.copy(V(r.x, r.y));
    const rBase = new THREE.Mesh(gearGeo(r.r + 6, r.r + 1, 30, 10), M.brass); rg.add(rBase);
    const pedestal = new THREE.CylinderGeometry(r.r - 6, r.r, 14, 40); pedestal.translate(0, 7, 0); const rPed = new THREE.Mesh(pedestal, M.copper); rg.add(rPed);
    this.reactorProc = [rBase, rPed];
    this.plasmaU = { t: { value: 0 }, charge: { value: 0 }, flash: { value: 0 } };
    const plasma = new THREE.ShaderMaterial({
      uniforms: this.plasmaU,
      vertexShader: 'varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float t; uniform float charge; uniform float flash; varying vec3 vP; varying vec3 vN;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){ float sp = 0.6 + charge*3.0; vec3 p = vP*0.12;
          float n = n3(p*2.0 + vec3(0.0, t*sp, t*0.3*sp)) * 0.6 + n3(p*5.0 - vec3(t*sp*1.3)) * 0.4;
          float veins = smoothstep(0.45, 0.5, n) - smoothstep(0.5, 0.56, n);
          float rim = pow(1.0 - abs(dot(vN, vec3(0,0,1))), 2.0);
          vec3 c = mix(vec3(0.1,0.35,1.0), vec3(0.75,0.95,1.0), n) * (0.6 + charge*1.6 + flash*3.0) + veins*vec3(1.2,1.4,2.0)*(1.0+charge*2.0) + rim*vec3(0.3,0.6,1.0);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(24, 32, 24), plasma); core.position.y = 50; rg.add(core); this.reactorCore = core;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(r.r - 3, 40, 28), new THREE.MeshPhysicalMaterial({ color: 0xeef6ff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false, envMapIntensity: 2.4, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02 }));
    orb.position.y = 50; orb.userData.noShadow = true; rg.add(orb); this.reactorOrb = orb;
    this.cage = new THREE.Group(); this.cage.position.y = 50;
    for (let k = 0; k < 3; k++) { const t = new THREE.Mesh(new THREE.TorusGeometry(r.r - 1, 1.6, 8, 48), M.brass); t.rotation.set(Math.PI / 2, (k * Math.PI) / 3, 0); t.rotation.order = 'YXZ'; this.cage.add(t); }
    rg.add(this.cage);
    // orrery above the reactor
    const orr = (this.orrery = new THREE.Group()); orr.position.y = 118;
    const sun = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb040, emissiveIntensity: 2 })); orr.add(sun);
    this.planets = [];
    for (const [rad, size, col, speed] of [[22, 3, 0x8fd0ff, 1.6], [34, 4.5, 0xd47a4a, 1.0], [48, 3.5, 0x9be07a, 0.6]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.7, 6, 64).rotateX(Math.PI / 2), M.brass); orr.add(ring);
      const piv = new THREE.Group(); const pl = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.4, metalness: 0.3 })); pl.position.x = rad; piv.add(pl); orr.add(piv);
      this.planets.push({ piv, speed });
    }
    const mast = new THREE.CylinderGeometry(1.4, 1.4, 22, 8); mast.translate(0, -11, 0); orr.add(new THREE.Mesh(mast, M.brass));
    rg.add(orr);
    tg.add(rg);

    // Saucers: lock (containment ring) and vault (+ floating grimoire)
    this.saucers = {};
    for (const s of L.SAUCERS) {
      const g = new THREE.Group(); g.position.copy(V(s.x, s.y));
      const hole = new THREE.Mesh(new THREE.CircleGeometry(s.r + 4, 24).rotateX(-Math.PI / 2), M.hole); hole.position.y = 0.4; g.add(hole);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(s.r + 6, 2.2, 8, 32).rotateX(Math.PI / 2), M.brass); rim.position.y = 1.5; g.add(rim);
      const glowM = new THREE.MeshBasicMaterial({ color: s.id === 'lock' ? 0x55bbff : 0xffaa44, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
      const glow = new THREE.Mesh(new THREE.RingGeometry(s.r + 8, s.r + 12, 32).rotateX(-Math.PI / 2), glowM); glow.position.y = 0.8; glow.userData.noShadow = true; g.add(glow);
      tg.add(g);
      this.saucers[s.id] = { g, glowM };
    }
    // grimoire
    const book = (this.book = new THREE.Group());
    const coverM = S.triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), S.MAT.leather(), { scale: 45, bump: 0.8, tint: 0.9 });
    const pageM = new THREE.MeshStandardMaterial({ color: 0xf0e2c0, roughness: 0.8 });
    const mkHalf = (sgn) => { const h = new THREE.Group(); const c = new THREE.BoxGeometry(34, 3, 46); c.translate(sgn * 17, 0, 0); h.add(new THREE.Mesh(c, coverM)); const p = new THREE.BoxGeometry(31, 5, 42); p.translate(sgn * 16, 3, 0); h.add(new THREE.Mesh(p, pageM)); const clasp = new THREE.BoxGeometry(4, 4, 10); clasp.translate(sgn * 33, 2, 0); h.add(new THREE.Mesh(clasp, M.brass)); return h; };
    this.bookL = mkHalf(-1); this.bookR = mkHalf(1); book.add(this.bookL, this.bookR);
    const vault = L.SAUCERS.find((s) => s.id === 'vault');
    book.position.copy(V(vault.x, vault.y + 8, 80)); book.rotation.y = 0.3;
    this.bookGlow = new THREE.PointLight(0xffaa55, 0, 160, 2); this.bookGlow.position.set(0, 20, 0); // (not added: keeps the light count ≤ 8)
    tg.add(book);
    this.bookOpen = 1; this.bookSlam = 0;

    // Gear drop targets
    this.drops = [];
    const embTex = T.gearEmblemTexture();
    for (const d of L.DROPS) {
      const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) - 2;
      const g = new THREE.Group(); g.position.copy(V((d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2)); g.rotation.y = Math.atan2(d.b[1] - d.a[1], d.b[0] - d.a[0]);
      // an upright brass gear sunk in its slot: its arc of teeth reaches the target's height (24) and its
      // chord at the playfield is the target's width, so it fills the same space as the old plate
      const face = new THREE.Group();
      const R = (len * len / 4 + 576) / 48, cy = 24 - R;
      const gear = new THREE.Mesh(gearExtrude(gearShape(R, R - 3.2, 14, 0, 5, 2.2), 4.5).translate(0, cy, -2.25), M.brassDark);
      face.add(gear);
      const emb = new THREE.Mesh(new THREE.CircleGeometry(R * 0.34, 28), new THREE.MeshStandardMaterial({ map: embTex, metalness: 0.8, roughness: 0.35 }));
      emb.position.set(0, cy, 2.45); face.add(emb);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.36, 0.8, 6, 28), M.brass); rim.position.set(0, cy, 2.4); face.add(rim);
      g.add(face);
      const slot = new THREE.Mesh(new THREE.PlaneGeometry(len + 2, 7).rotateX(-Math.PI / 2), M.hole); slot.position.y = 0.3; g.add(slot);
      tg.add(g);
      this.drops.push({ face, h: 0 });
    }

    // Crystal standups in the upper-left pocket
    this.crystals = [];
    for (const s of L.STANDUPS) {
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l; // normal (toward the mouth)
      const nrm = nx * 0.697 + ny * -0.717 > 0 ? [nx, ny] : [-nx, -ny];
      const m = new THREE.MeshPhysicalMaterial({ color: 0xc69bff, emissive: 0x8a40ff, emissiveIntensity: 0.4, roughness: 0.1, transparent: true, opacity: 0.85 });
      const g = new THREE.Group(); g.position.copy(V(s.x - nrm[0] * 6, s.y - nrm[1] * 6));
      for (const [ox, oz, hgt, tilt] of [[0, 0, 36, 0], [-6, 3, 24, 0.35], [6, -2, 26, -0.3]]) {
        const c = new THREE.CylinderGeometry(0.5, 6, hgt, 6); c.translate(0, hgt / 2, 0);
        const cm = new THREE.Mesh(c, m); cm.position.set(ox, 0, oz); cm.rotation.z = tilt; g.add(cm);
      }
      tg.add(g);
      this.crystals.push({ m, flash: 0 });
    }

    // Slingshots: carved body, lit plate, rubber band, kicker
    this.slings = [];
    const slingTex = S.slingArt();
    for (const s of L.SLINGS) {
      // blackened-iron body
      const body = extrude([s.a, s.inner, s.b], 22); this.tg.add(new THREE.Mesh(body, M.iron));
      const cxp = (s.a[0] + s.inner[0] + s.b[0]) / 3, cyp = (s.a[1] + s.inner[1] + s.b[1]) / 3;
      const inset = [s.a, s.inner, s.b].map(([x, y]) => [cxp + (x - cxp) * 0.84, cyp + (y - cyp) * 0.84]);
      // smoked-glass cover plate with the Gemini art (cut to the triangle; mirrored on the right)
      const plateM = new THREE.MeshPhysicalMaterial({ map: slingTex.map, emissiveMap: slingTex.glow, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
      const pg = extrude(inset, 1.5, 23, 0.6);
      const xs = inset.map((q) => q[0]), ys = inset.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const mirror = s.inner[0] > cxp; // right sling: its right angle is on the right
      const pos = pg.attributes.position, uv = pg.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const u = (pos.getX(i) - x0) / (x1 - x0), v = (-pos.getZ(i) - y0) / (y1 - y0);
        uv.setXY(i, mirror ? 1 - u : u, v);
      }
      const plate = new THREE.Mesh(pg, plateM); plate.userData.noShadow = true; this.tg.add(plate);
      // black rubber loop stretched round the three corner posts
      // corners in counter-clockwise order; round each corner from the incoming edge's
      // outward normal to the outgoing one's (convex, so the turn is always under 180°)
      let corners = [s.a, s.b, s.inner];
      const area = (corners[1][0] - corners[0][0]) * (corners[2][1] - corners[0][1]) - (corners[2][0] - corners[0][0]) * (corners[1][1] - corners[0][1]);
      if (area < 0) corners = corners.reverse();
      const outN = (p, q) => Math.atan2(-(q[0] - p[0]), q[1] - p[1]); // angle of (dy, -dx)
      const loop = [];
      for (let k = 0; k < 3; k++) {
        const p = corners[k], prev = corners[(k + 2) % 3], next = corners[(k + 1) % 3];
        const a0 = outN(prev, p); let da = outN(p, next) - a0;
        while (da < 0) da += Math.PI * 2; while (da >= Math.PI * 2) da -= Math.PI * 2;
        for (let j = 0; j <= 5; j++) { const t = a0 + (j / 5) * da; loop.push(V(p[0] + Math.cos(t) * 6.5, p[1] + Math.sin(t) * 6.5, 12)); }
      }
      const ring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop, true), 90, 2.6, 8, true), M.rubber);
      this.tg.add(ring);
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy);
      let nx = -dy / l, ny = dx / l; if (nx * (cxp - s.a[0]) + ny * (cyp - s.a[1]) > 0) { nx = -nx; ny = -ny; }
      // the striking rubber (kicks out on a hit) and a steel kicker blade behind it
      const band = new THREE.Group();
      const rub = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, l - 14, 10).rotateZ(Math.PI / 2), M.rubber); band.add(rub);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(l - 26, 7, 1.6).translate(0, 0, 4), M.chrome); band.add(blade);
      band.rotation.y = Math.atan2(dy, dx);
      const base = V((s.a[0] + s.b[0]) / 2 + nx * 4, (s.a[1] + s.b[1]) / 2 + ny * 4, 12);
      band.position.copy(base); this.tg.add(band);
      this.slings.push({ id: s.id, band, base, n: V(nx, ny, 0), plateM, flash: 0, mid: V((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, 14) });
    }

    // Astrolabe spinner across the left orbit
    const sp = (this.spinner = new THREE.Group()); sp.position.copy(V(32, 560, 40));
    const bar = new THREE.CylinderGeometry(1.8, 1.8, 66, 8); bar.rotateZ(Math.PI / 2); bar.translate(33, 40, -560); this.tg.add(new THREE.Mesh(bar, M.brass));
    const plate = new THREE.Group();
    plate.add(new THREE.Mesh(new THREE.TorusGeometry(15, 1.6, 8, 32), M.brass));
    plate.add(new THREE.Mesh(new THREE.TorusGeometry(10, 0.9, 6, 32).rotateY(Math.PI / 2), M.brass));
    plate.add(new THREE.Mesh(new THREE.CircleGeometry(14, 32), (this.astroPlateM = new THREE.MeshStandardMaterial({ color: 0xc9a04a, metalness: 0.9, roughness: 0.3, transparent: true, opacity: 0.55, side: THREE.DoubleSide, emissive: 0xffc860, emissiveIntensity: 0 }))));
    plate.position.y = -16; sp.add(plate);
    this.tg.add(sp);
    this.spinAng = 0; this.spinVel = 0;

    // Lodestone Lift plate (brass grate, glows when the lift is lit)
    const z = L.ZONES.liftPlate;
    const lp = new THREE.Group(); lp.position.copy(V((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2, 0.3));
    lp.add(new THREE.Mesh(new THREE.RingGeometry(18, 24, 32).rotateX(-Math.PI / 2), M.brass));
    for (let k = -2; k <= 2; k++) { const bar2 = new THREE.BoxGeometry(34, 1, 2.2); bar2.translate(0, 0.4, k * 7); lp.add(new THREE.Mesh(bar2, M.brassDark)); }
    this.liftGlowM = new THREE.MeshBasicMaterial({ color: 0x55aaff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    lp.add(new THREE.Mesh(new THREE.CircleGeometry(18, 32).rotateX(-Math.PI / 2), this.liftGlowM));
    this.tg.add(lp);

    // Potion vat in the left apron dead space; steam boiler on the right
    const vat = (this.vat = new THREE.Group()); vat.position.copy(V(92, 92));
    const tub = new THREE.CylinderGeometry(34, 30, 40, 32, 1, true); tub.translate(0, 20, 0); vat.add(new THREE.Mesh(tub, new THREE.MeshPhysicalMaterial({ color: 0xe8fff0, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 2 })));
    vat.add(new THREE.Mesh(new THREE.TorusGeometry(34, 2.2, 8, 40).rotateX(Math.PI / 2).translate(0, 40, 0), M.brass));
    vat.add(new THREE.Mesh(new THREE.TorusGeometry(31, 2.2, 8, 40).rotateX(Math.PI / 2).translate(0, 2, 0), M.brass));
    this.liquidU = { t: { value: 0 }, splash: { value: 0 }, col: { value: new THREE.Color(0.27, 0.92, 0.33) } };
    const liquid = new THREE.Mesh(new THREE.CircleGeometry(33, 48).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: this.liquidU, transparent: true,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float t; uniform float splash; uniform vec3 col; varying vec2 vUv;
        void main(){ vec2 p = vUv - 0.5; float r = length(p);
          float w = sin(r*60.0 - t*6.0)*0.5+0.5; float w2 = sin((p.x+p.y)*40.0 + t*2.3)*0.5+0.5;
          float s = sin(r*90.0 - t*20.0)*splash*smoothstep(0.5,0.0,r);
          vec3 c = mix(col*0.06, col*0.6, w*0.3 + w2*0.2 + s);
          gl_FragColor = vec4(c*(0.75 + s*0.8), 0.9); }`,
    }));
    liquid.position.y = 30; liquid.userData.noShadow = true; vat.add(liquid);
    this.tg.add(vat);
    const boiler = new THREE.Group(); boiler.position.copy(V(396, 92));
    const tank = new THREE.CylinderGeometry(24, 24, 56, 28); tank.translate(0, 28, 0); boiler.add(new THREE.Mesh(tank, M.copper));
    const dome = new THREE.SphereGeometry(24, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2); dome.translate(0, 56, 0); boiler.add(new THREE.Mesh(dome, M.copper));
    for (const y of [10, 30, 50]) boiler.add(new THREE.Mesh(new THREE.TorusGeometry(24.5, 1.4, 6, 32).rotateX(Math.PI / 2).translate(0, y, 0), M.brass));
    const gauge = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshStandardMaterial({ map: T.clockFaceTexture(), roughness: 0.4 })); gauge.position.set(0, 36, 24.6); boiler.add(gauge);
    const chimney = new THREE.CylinderGeometry(4, 5, 30, 12); chimney.translate(10, 80, 0); boiler.add(new THREE.Mesh(chimney, M.brassDark));
    this.tg.add(boiler); this.boiler = boiler;
    this.boilerTop = V(406, 92, 112);
    // candles + gears in dead corners
    const candleM = new THREE.MeshStandardMaterial({ color: 0xf0e6cc, roughness: 0.8 });
    const flameM = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffa030, emissiveIntensity: 4 });
    this.flames = [];
    for (const [x, y, hgt] of [[70, 830, 30], [84, 846, 22], [60, 812, 18], [36, 300, 0]]) {
      if (!hgt) continue;
      const c = new THREE.CylinderGeometry(4, 4.5, hgt, 12); c.translate(x, hgt / 2, -y); this.tg.add(new THREE.Mesh(c, candleM));
      const f = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 6).scale(1, 2, 1), flameM); f.position.copy(V(x, y, hgt + 4)); f.userData.noShadow = true; this.tg.add(f); this.flames.push(f);
    }
  }

  // -------------------------------------------------------------- flippers
  buildFlippers() {
    const M = this.M;
    this.flippers = new Map();
    const runeM = new THREE.MeshStandardMaterial({ color: 0x113344, emissive: 0x44ddff, emissiveIntensity: 1.6 });
    // polished obsidian bats: dark like the table, outlined and inlaid with glowing rune light
    const obsidianM = new THREE.MeshPhysicalMaterial({ color: 0x14121a, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
    for (const f of this.t.main.flippers) {
      const piv = new THREE.Group(); piv.position.copy(V(f.x, f.y));
      const side = f.side === 'left' ? 1 : -1;
      const entry = { f, piv, gears: [], fingers: [] };
      if (!f.gauntlet) {
        piv.add(new THREE.Mesh(extrude(capsuleShape(f.len, f.r0, f.r1), 20, 1, 1.2), obsidianM));
        // glowing rune strips along both edges (they flare as the flipper swings)
        const glowM = runeM.clone();
        // one continuous glowing band all round the outline, so the tip reads as clearly as the edges
        const band = new THREE.Shape(capsuleShape(f.len, f.r0 + 2.1, f.r1 + 2, 24).map(([x, y]) => new THREE.Vector2(x, y)));
        band.holes.push(new THREE.Path(capsuleShape(f.len, f.r0 - 0.5, f.r1 - 0.4, 24).reverse().map(([x, y]) => new THREE.Vector2(x, y))));
        const bandG = new THREE.ExtrudeGeometry(band, { depth: 5, bevelEnabled: false, curveSegments: 24 }); bandG.rotateX(-Math.PI / 2); bandG.translate(0, 8, 0);
        piv.add(new THREE.Mesh(bandG, glowM));
        // rune inlay line along the top, ending in a glowing jewel at the tip
        const inlay = [[12, -1.5], [f.len - 6, -0.8], [f.len - 6, 0.8], [12, 1.5]];
        piv.add(new THREE.Mesh(extrude(inlay, 0.5, 22.1), glowM));
        const jewel = new THREE.CylinderGeometry(f.r1 * 0.55, f.r1 * 0.55, 0.8, 20); jewel.translate(f.len, 22.3, 0);
        piv.add(new THREE.Mesh(jewel, glowM));
        const hub = new THREE.CylinderGeometry(8, 9, 26, 20); hub.translate(0, 13, 0); piv.add(new THREE.Mesh(hub, M.brass));
        const gear = new THREE.Mesh(gearGeo(15, 12.5, 12, 3, 3), M.brass); gear.position.y = 26; piv.add(gear); entry.gears.push(gear);
        entry.rune = glowM;
      } else {
        // Mechanical Gauntlet: brass forearm, wrist piston, articulated fingers
        piv.add(new THREE.Mesh(extrude(capsuleShape(f.len - 14, f.r0, f.r1 + 2), 18, 2, 1.5), M.brass));
        const piston = new THREE.CylinderGeometry(3, 3, 34, 10); piston.rotateZ(Math.PI / 2); piston.translate(22, 24, 0); piv.add(new THREE.Mesh(piston, M.chrome));
        const cyl = new THREE.CylinderGeometry(4.5, 4.5, 16, 12); cyl.rotateZ(Math.PI / 2); cyl.translate(10, 24, 0); piv.add(new THREE.Mesh(cyl, M.brassDark));
        entry.piston = piv.children[1];
        const hand = new THREE.Group(); hand.position.set(f.len - 14, 0, 0); piv.add(hand);
        hand.add(new THREE.Mesh(new THREE.BoxGeometry(16, 16, 18).translate(6, 10, 0), M.brass));
        for (let k = 0; k < 4; k++) {
          const fg = new THREE.Group(); fg.position.set(13, 8 + (k % 2) * 2, -7.5 + k * 5);
          const seg1 = new THREE.CylinderGeometry(2.1, 2.3, 12, 8); seg1.rotateZ(Math.PI / 2); seg1.translate(6, 0, 0); fg.add(new THREE.Mesh(seg1, M.brass));
          const knuckle = new THREE.SphereGeometry(2.6, 8, 6); knuckle.translate(12, 0, 0); fg.add(new THREE.Mesh(knuckle, M.copper));
          hand.add(fg); entry.fingers.push(fg);
        }
        const mount = new THREE.CylinderGeometry(13, 13, 30, 20); mount.translate(0, 15, 0); piv.add(new THREE.Mesh(mount, M.copper));
        const gear = new THREE.Mesh(gearGeo(16, 13, 12, 3, 4), M.brass); gear.position.y = 30; piv.add(gear); entry.gears.push(gear);
      }
      this.tg.add(piv);
      this.flippers.set(f.id, entry);
    }
  }

  // -------------------------------------------------------------- ramp / lift / pipe
  buildRamp() {
    const M = this.M, tg = this.tg;
    const ramp = new Path(L.RAMP.pts, 18);
    const pts = ramp.p.filter((_, i) => i % 2 === 0).map((p) => V(p[0], p[1], p[2] + R));
    // trim the tail where it reaches the playfield (the ball drops out of the tube there)
    const keep = pts.filter((p, i) => i < pts.length * 0.5 || p.y > R + 10);
    // (its own glass: it glows orange once the alembic's fire is back, chapter II)
    this.rampTubeM = M.glassTube.clone(); this.rampTubeM.emissive = new THREE.Color(0xff8c1a); this.rampTubeM.emissiveIntensity = 0;
    const tube = new THREE.Mesh(tubeAlong(keep, 17, 260, 14), this.rampTubeM); tube.userData.noShadow = true; tg.add(tube);
    this.rampPts = keep;
    const tor = new THREE.TorusGeometry(17.5, 1.6, 6, 24);
    for (let i = 3; i < keep.length - 2; i += 9) {
      const ring = new THREE.Mesh(tor, M.copper); ring.position.copy(keep[i]);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), keep[i + 1].clone().sub(keep[i]).normalize()); tg.add(ring);
    }
    // copper funnel mouth
    const mouth = new THREE.Mesh(new THREE.CylinderGeometry(26, 20, 24, 24, 1, true, Math.PI * 0.05, Math.PI * 0.9), M.copper);
    mouth.material = M.copper; mouth.rotation.x = Math.PI / 2; mouth.rotation.z = Math.PI; mouth.position.copy(V(330, 612, 12)); tg.add(mouth);

    // Lift: twin brass rails + chain links
    const lift = new Path(L.LIFT.pts, 12);
    this.liftPath = lift;
    for (const off of [-11, 11]) {
      const rail = [];
      for (let i = 0; i < lift.p.length; i++) {
        const p = lift.p[i], q = lift.p[Math.min(lift.p.length - 1, i + 1)], pr = lift.p[Math.max(0, i - 1)];
        const tx = q[0] - pr[0], ty = q[1] - pr[1], tl = Math.hypot(tx, ty) || 1;
        rail.push(V(p[0] - (ty / tl) * off, p[1] + (tx / tl) * off, p[2] + 4));
      }
      tg.add(new THREE.Mesh(tubeAlong(rail, 1.6, 160, 6), M.brass));
    }
    const link = new THREE.BoxGeometry(6, 3, 14);
    this.links = new THREE.InstancedMesh(link, M.steel, 36); tg.add(this.links);
    this.liftPhase = 0;
    // a few support pylons under the lift (outside the ball's paths: they stand on walls/toys)
    // Return pipe: copper tube, the playfield end cut where it is low
    const pipe = new Path(L.PIPE.pts, 12);
    const ppts = pipe.p.map((p) => V(p[0], p[1], p[2] + R)).filter((p) => p.y > R + 14);
    tg.add(new THREE.Mesh(tubeAlong(ppts, 17, 120, 14), M.copper));
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(28, 18, 16, 24, 1, true), M.copper); funnel.position.copy(V(-80, 494, L.DECK_H + 2)); tg.add(funnel);
  }

  // -------------------------------------------------------------- annex deck
  buildAnnex() {
    const M = this.M, tg = this.tg, H = L.DECK_H;
    const ag = (this.annex = new THREE.Group()); tg.add(ag);
    const arcPts = L.arc(-170, 710, 50, 180, 90).slice(1);
    const board = [[-151, 498], [-151, 532], [-220, 600], [-220, 710], ...arcPts, [-10, 760], [0, 751.4], [0, 540.9], [-9, 532], [-9, 498]];
    const deckTex = T.annexTextures();
    const g = extrude(board, 8, H - 8);
    // planar UVs over the deck bounds
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 220) / 280, (-pos.getZ(i) - 470) / 290);
    this.deckBoard = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: deckTex.map, emissiveMap: deckTex.emissive, emissive: 0xffffff, emissiveIntensity: 1.2, color: 0x8a8080, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35 }));
    ag.add(this.deckBoard);
    const edge = wallGeo([...board, board[0]], 2.2, 3, H - 9); ag.add(new THREE.Mesh(edge, M.brass));
    // glass shelf over the main playfield
    const gl = new THREE.Mesh(extrude([[0, 540.9], [0, 751.4], [60, 700], [60, 600]], 3, H - 3), new THREE.MeshPhysicalMaterial({ color: 0xcfefff, roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false }));
    gl.userData.noShadow = true; ag.add(gl);
    // rails
    for (const w of L.DECK.walls) ag.add(new THREE.Mesh(wallGeo(w.pts, w.r, w.h, H), M.brass));
    for (const p of L.DECK.posts) { const c = new THREE.CylinderGeometry(p.r, p.r, 22, 12); c.translate(p.x, H + 11, -p.y); ag.add(new THREE.Mesh(c, M.chrome)); }
    // brackets and the big gear under the overhang
    for (const y of [560, 650, 740]) {
      const strut = new THREE.CylinderGeometry(3, 3, 230, 8); strut.rotateZ(Math.atan2(150, 170)); strut.translate(-90, -40, -y); ag.add(new THREE.Mesh(strut, M.brassDark));
    }
    this.bigGear = fancyGear(M, 78, 22, 10, M.brass, 6); this.bigGear.position.set(-120, -50, -500); ag.add(this.bigGear);
    this.smallGear = fancyGear(M, 36, 12, 10, M.copper, 5); this.smallGear.position.set(-196, -126, -505); ag.add(this.smallGear);
    // crystal bumper
    const cb = L.DECK.bumpers[0];
    const cbg = new THREE.Group(); cbg.position.copy(V(cb.x, cb.y, H));
    cbg.add(new THREE.Mesh(gearGeo(cb.r + 7, cb.r + 4, 12, 4, cb.r - 2), M.brass));
    this.deckCrystalM = new THREE.MeshPhysicalMaterial({ color: 0x9ff0ff, emissive: 0x30d0ff, emissiveIntensity: 0.8, roughness: 0.1, transparent: true, opacity: 0.85 });
    for (const [ox, oz, hgt, tilt] of [[0, 0, 34, 0], [-6, 4, 22, 0.4], [6, -3, 24, -0.35], [2, 7, 18, 0.2]]) {
      const c = new THREE.CylinderGeometry(0.6, 6, hgt, 6); c.translate(0, hgt / 2, 0); const m = new THREE.Mesh(c, this.deckCrystalM); m.position.set(ox, 0, oz); m.rotation.z = tilt; cbg.add(m);
    }
    ag.add(cbg);
    this.deckBumper = { flash: 0, pos: V(cb.x, cb.y, H + 20) };
    // rune tablets
    const slateM = new THREE.MeshStandardMaterial({ color: 0x2a2830, roughness: 0.85, metalness: 0.05 });
    this.runeTabs = L.DECK.standups.map((s, i) => {
      const m = new THREE.MeshStandardMaterial({ color: 0x2a2622, emissive: 0xffffff, emissiveMap: T.glyphTexture(i + 3, '#7ef'), emissiveIntensity: 0.15, roughness: 0.5 });
      const arch = (w, h, r) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h - r); sh.absarc(0, h - r, w / 2, 0, Math.PI, false); sh.lineTo(-w / 2, 0); return sh; };
      const tab = new THREE.Group();
      tab.add(new THREE.Mesh(gearExtrude(arch(27, 23, 13.5), 4.5).translate(0, 0, -2.25), M.brassDark));   // the brass frame
      tab.add(new THREE.Mesh(gearExtrude(arch(23, 20.5, 11.5), 5).translate(0, 0.8, -2.5), slateM));       // the slate inside it
      const fg = new THREE.ShapeGeometry(arch(18, 17, 9), 12), uv = fg.attributes.uv, pp = fg.attributes.position;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (pp.getX(k) + 10) / 20, (pp.getY(k) + 1) / 20);
      const glyph = new THREE.Mesh(fg.translate(0, 2.2, 2.6), m); tab.add(glyph);
      tab.position.copy(V(s.x, s.y + 4, H)); ag.add(tab);
      return { m, flash: 0 };
    });
    // inkwell
    const ink = L.DECK.saucers[0];
    const iw = new THREE.Group(); iw.position.copy(V(ink.x, ink.y, H));
    iw.add(new THREE.Mesh(new THREE.CircleGeometry(ink.r + 3, 20).rotateX(-Math.PI / 2).translate(0, 0.5, 0), M.hole));
    const pot = new THREE.CylinderGeometry(ink.r + 7, ink.r + 9, 8, 24, 1, true); pot.translate(0, 4, 0); iw.add(new THREE.Mesh(pot, new THREE.MeshPhysicalMaterial({ color: 0x223355, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.8, side: THREE.DoubleSide })));
    iw.add(new THREE.Mesh(new THREE.TorusGeometry(ink.r + 8, 1.4, 6, 24).rotateX(Math.PI / 2).translate(0, 8, 0), M.brass));
    const quill = new THREE.Mesh(new THREE.ConeGeometry(3, 60, 8).rotateZ(0.5).translate(18, 30, 6), new THREE.MeshStandardMaterial({ color: 0xf4f0ea, roughness: 0.7 }));
    iw.add(quill); this.inkQuill = quill;
    ag.add(iw);
    this.annex = ag; this.inkModelAt = V(46, 745, H);   // the generated inkwell stands in the dead corner behind the saucer
    this.inkwellPos = V(ink.x, ink.y, H + 6);
    // quill flippers
    const quillM = new THREE.MeshStandardMaterial({ color: 0xa8acb4, metalness: 0.85, roughness: 0.34 });
    const nibM = new THREE.MeshStandardMaterial({ color: 0x0a1a33, emissive: 0x3aa0ff, emissiveIntensity: 0.7 });
    for (const f of this.t.deck.flippers) {
      const piv = new THREE.Group(); piv.position.copy(V(f.x, f.y, H));
      const side = f.side === 'left' ? 1 : -1;
      const feather = [];
      for (let i = 0; i <= 12; i++) { const t = i / 12; feather.push([t * f.len, side * (f.r0 * (1 - t) + f.r1 * t + Math.sin(t * Math.PI) * 2)]); }
      for (let i = 12; i >= 0; i--) { const t = i / 12; feather.push([t * f.len, -side * (f.r0 * (1 - t) + f.r1 * t)]); }
      piv.add(new THREE.Mesh(extrude(side > 0 ? feather : feather.slice().reverse(), 12, 1, 1), quillM));
      const nib = [[f.len - 10, -f.r1], [f.len + f.r1 + 3, 0], [f.len - 10, f.r1]];
      piv.add(new THREE.Mesh(extrude(nib, 13, 0.5), nibM));
      const vane = new THREE.Mesh(new THREE.BoxGeometry(f.len * 0.9, 1, 1.4).translate(f.len * 0.45, 13.5, 0), nibM); piv.add(vane);
      const hub = new THREE.CylinderGeometry(6, 6, 16, 16); hub.translate(0, 8, 0); piv.add(new THREE.Mesh(hub, M.brass));
      ag.add(piv);
      this.flippers.set(f.id, { f, piv, gears: [], fingers: [], nibM });
    }
  }

  // -------------------------------------------------------------- backbox
  buildBackbox() {
    const M = this.M, tg = this.tg;
    const bb = new THREE.Group(); tg.add(bb);
    const back = new THREE.BoxGeometry(600, 420, 30); back.translate(262, 210, -1012); bb.add(new THREE.Mesh(back, M.cabinetDark));
    // Gemini back wall, self-lit like a backglass; the storm video plays in its window
    this.panelM = new THREE.MeshBasicMaterial({ map: T.backpanelTexture(), color: 0xdddddd });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(560, 380), this.panelM);
    panel.position.set(262, 210, -996); bb.add(panel);
    this.storm = T.stormVideo();
    // window = picture px x 660..1340, y 130..1201 of 2000 x 1333 (0.28 x 0.285 mm/px)
    this.stormM = new THREE.MeshBasicMaterial({ map: this.storm.tex, alphaMap: T.featherMask(0.05), transparent: true, color: 0xdddddd, depthWrite: false });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(680 * 0.28, 1071 * 0.285), this.stormM);
    win.position.set(262, 210 + 0.3, -995.6); bb.add(win);
    const tryPlay = () => { const p = this.storm.video.play(); if (p) p.catch(() => {}); };
    tryPlay();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, () => { if (this.storm.video.paused) tryPlay(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tryPlay(); });
    // shelf
    const shelf = new THREE.BoxGeometry(580, 8, 46); shelf.translate(262, 120, -975); bb.add(new THREE.Mesh(shelf, M.cabinet));
    // clock
    const clock = new THREE.Group(); clock.position.set(79, 241, -990); clock.scale.setScalar(0.9); // on the painted plaque
    clock.add(new THREE.Mesh(new THREE.CircleGeometry(62, 48), new THREE.MeshStandardMaterial({ map: T.clockFaceTexture(), roughness: 0.5 })));
    clock.add(new THREE.Mesh(new THREE.TorusGeometry(64, 5, 10, 48), M.brass));
    const handG = (len, w) => { const g = new THREE.BoxGeometry(w, len, 2); g.translate(0, len / 2, 2); return new THREE.Mesh(g, M.cabinetDark); };
    this.hourHand = handG(34, 4); this.minHand = handG(52, 2.5); clock.add(this.hourHand, this.minHand);
    bb.add(clock); this.clock = clock;
    // gear wall
    this.wallGears = [];
    for (const [x, y, r, t, sp] of [[478, 336, 44, 14, 0.3], [522, 286, 24, 8, -0.6], [418, 300, 26, 10, 0.5], [532, 372, 16, 6, 0.75]]) {
      const gm = fancyGear(M, r, t, 6, t % 4 ? M.brass : M.copper, 5);
      gm.position.set(x, y, -994); bb.add(gm); this.wallGears.push({ gm, sp, t });
    }
    // potion bottles on the shelf
    const cols = [0x40ff90, 0xff4060, 0x60a0ff, 0xffc040, 0xc060ff];
    this.bottles = [];
    for (let i = 0; i < 9; i++) {
      const c = cols[i % cols.length];
      const m = new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, roughness: 0.1, transparent: true, opacity: 0.8 });
      const hgt = 26 + (i * 13) % 22;
      const b = new THREE.Group(); b.position.set(24 + i * 60, 124, -972 + (i % 2) * 8);
      b.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 10, hgt, 14).translate(0, hgt / 2, 0), m));
      b.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 12, 8).translate(0, hgt + 6, 0), M.glassTube));
      b.add(new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 5, 8).translate(0, hgt + 13, 0), M.cabinet));
      bb.add(b); this.bottles.push(b);
    }
    // Isadora's diary: eight torn pages standing in the gaps between the bottles. A found page
    // glows warm; the chapter being played breathes; the rest stay dark parchment.
    this.pageTags = [];
    for (let i = 0; i < 8; i++) {
      const c = document.createElement('canvas'); c.width = 64; c.height = 96;
      const x = c.getContext('2d');
      x.fillStyle = '#e9d6a8'; x.beginPath(); x.moveTo(3, 4); x.lineTo(60, 2); x.lineTo(62, 50); x.lineTo(58, 93); x.lineTo(30, 90); x.lineTo(5, 94); x.lineTo(2, 48); x.closePath(); x.fill();
      x.strokeStyle = '#8a6a3a'; x.lineWidth = 2; x.stroke();
      x.fillStyle = '#5a3a18'; for (let k = 0; k < 6; k++) x.fillRect(10, 52 + k * 6, 30 + ((k * 17) % 14), 1.5);
      x.font = 'bold 26px Georgia'; x.textAlign = 'center'; x.fillText(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][i], 32, 36);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffc070, emissiveIntensity: 0, color: 0x3a3028, roughness: 0.9, transparent: true, alphaTest: 0.5 });
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(26, 39), m);
      tag.position.set(54 + i * 60, 124 + 20, -960); tag.rotation.x = -0.12;
      bb.add(tag); this.pageTags.push({ tag, m, pop: 0 });
    }
    this.pages = []; this.pageCur = -1;
    this.backbox = bb;
  }

  // -------------------------------------------------------------- the machines wake (Stage B "What wakes up")
  // Each chapter won wakes one machine and it stays awake: for the rest of the game, and in story
  // mode for as long as its page is saved (this.pages). Asleep they stand frozen in the Still.
  //   I   Cinder breathes again and snorts steam; the astrolabe spinner glows gold
  //   II  the furnace glows behind the alembic ramp and the glass tube runs orange
  //   III the orrery turns again (frozen still until then)
  //   IV  the winner's rosette hangs on the back panel
  //   V   the Annex runes stay softly lit and the quills trail ink
  //   VI  the vat bubbles in the potion's colour; hidden writing glows round the magic circle
  //   VII the side lanterns burn steady again (they sputter until then)
  //   VIII the reactor plasma runs at full
  buildWake() {
    const dot = T.softDot(), tg = this.tg;
    const glow = (color, size, at) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.scale.setScalar(size); sp.position.copy(at); sp.userData.noShadow = true; tg.add(sp); return sp;
    };
    this.wake = { k: new Array(8).fill(0), pop: new Array(8).fill(0), snortT: 4, orr: 0 };
    // I: a gold halo round the astrolabe plate
    this.astroGlow = glow(0xffc860, 72, V(32, 560, 24));
    this.astroGhost = glow(0x2aa8ff, 120, V(32, 560, 30));   // awake: a pale ghostly light that never quite settles
    this.ghostCol = new THREE.Color(0x3ab8ff); this.inkBlue = new THREE.Color(0x8ab0ff); this.goldCol = new THREE.Color(0xffc860);
    // II: the furnace behind the ramp: an ember glow under the tube's top bend and a warm light
    const top = this.rampPts.reduce((a, p) => (p.y > a.y ? p : a), this.rampPts[0]);
    this.furnaceGlow = glow(0xff5a10, 130, top.clone().add(new THREE.Vector3(0, -6, -14)));
    this.furnaceLight = new THREE.PointLight(0xff6a20, 0, 420, 1.6); this.furnaceLight.position.copy(top).add(new THREE.Vector3(0, 10, -20)); tg.add(this.furnaceLight);
    // IV: the rosette on the back panel, right of the storm window
    const tex = new THREE.TextureLoader().load(rosetteUrl); tex.colorSpace = THREE.SRGBColorSpace;
    const ros = new THREE.Mesh(new THREE.PlaneGeometry(46, 80), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05, color: 0xe8e0d0 }));
    const piv = new THREE.Group(); piv.position.set(505, 262, -993); ros.position.y = -38; piv.add(ros); piv.visible = false;
    this.backbox.add(piv); this.rosette = piv;
    // VI: hidden writing round the magic circle, only seen once the Potion of Seeing is brewed
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const x = c.getContext('2d'); x.translate(256, 256);
    x.fillStyle = '#fff'; x.shadowColor = '#fff'; x.shadowBlur = 6; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = 'italic 30px Georgia, serif';
    const words = 'the key sleeps in the storm \u2022 wake them all and the vault will open \u2022 I. \u2022 ';
    let a = 0; const r = 218;
    for (let n = 0; a < Math.PI * 2 - 0.05; n++) {
      const ch = words[n % words.length], w = x.measureText(ch).width;
      a += w / 2 / r; x.save(); x.rotate(a); x.fillText(ch, 0, -r); x.restore(); a += w / 2 / r;
    }
    const ink = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0xb89cff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    ink.scale.setScalar(T.MAGIC.d * 1.3); ink.position.set(T.MAGIC.x, 1.25, -T.MAGIC.y); ink.renderOrder = 4; ink.userData.noShadow = true; ink.visible = false;
    tg.add(ink); this.hiddenInk = ink;
    // every machine brought to life keeps a glow (Noam 2026-12-15): it rises while its chapter is
    // played (the orrery: the faster it turns, the brighter) and stays once the page is won
    // (I and II have theirs: the astrolabe's halo and the furnace; VII its lanterns' pools of light)
    const onto = (sp, parent) => { tg.remove(sp); parent.add(sp); sp.position.set(0, 0, 0); return sp; };
    this.auras = {
      orr: glow(0xa8dcff, 160, V(L.REACTOR.x, L.REACTOR.y, 120)),
      ros: onto(glow(0xffd070, 120, new THREE.Vector3()), piv),
      book: onto(glow(0x6a9aff, 130, new THREE.Vector3()), this.book),
      vat: glow(0xffffff, 120, V(92, 92, 40)),
      core: glow(0x66ccff, 200, V(L.REACTOR.x, L.REACTOR.y, 64)),
    };
    this.auras.ros.position.set(0, -38, -2); this.auras.book.position.set(0, 10, 0);
    this.vatCol = new THREE.Color(0.27, 0.92, 0.33); this.vatTarget = new THREE.Color();
    // the chapters' acts (story pass 2026-12-12): II the potion bottles light as the fire is carried
    // up; III frost on both orbit mouths (the spinner melts it) and on the orrery (the orbits crack it)
    this.bottleGlow = { value: 1 }; this.tubeFlare = 0;
    // frost: a haze with branching ice needles (drawn once), white-blue, over each orbit mouth and the orrery
    const fc = document.createElement('canvas'); fc.width = fc.height = 256;
    const fx = fc.getContext('2d'), fg = fx.createRadialGradient(128, 128, 0, 128, 128, 128);
    fg.addColorStop(0, 'rgba(255,255,255,0.55)'); fg.addColorStop(0.6, 'rgba(255,255,255,0.22)'); fg.addColorStop(1, 'rgba(255,255,255,0)');
    fx.fillStyle = fg; fx.fillRect(0, 0, 256, 256);
    fx.strokeStyle = 'rgba(255,255,255,0.9)'; fx.lineCap = 'round';
    const needle = (x, y, a, len, w, depth) => {
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      fx.lineWidth = w; fx.beginPath(); fx.moveTo(x, y); fx.lineTo(x2, y2); fx.stroke();
      if (depth > 0) for (const t of [0.35, 0.6, 0.85]) for (const sd of [-1, 1]) needle(x + (x2 - x) * t, y + (y2 - y) * t, a + sd * 1.0, len * 0.32, w * 0.6, depth - 1);
    };
    for (let k = 0; k < 9; k++) needle(128, 128, (k / 9) * Math.PI * 2 + 0.2, 70 + (k % 3) * 18, 2.6, 2);
    const frostT = new THREE.CanvasTexture(fc); frostT.colorSpace = THREE.SRGBColorSpace;
    const frostSp = (size, at) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: frostT, color: 0xd6efff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.scale.setScalar(size); sp.position.copy(at); sp.userData.noShadow = true; tg.add(sp); return sp;
    };
    this.frost = [V(28, 560, 12), V(462, 600, 12)].map((p) => frostSp(110, p));
    this.frostOrr = frostSp(115, V(L.REACTOR.x, L.REACTOR.y, 120));
    this.frostK = 0; this.frostOK = 0;
    this.flameLit = null; this.jet = null;
    // the finale: the storm's heart, a beating violet light over the shot it hovers above
    const hg = (this.heartG = new THREE.Group()); hg.visible = false;
    this.heartHalo = glow(0x8a50ff, 84, new THREE.Vector3()); this.heartCore = glow(0xf0e0ff, 30, new THREE.Vector3());
    tg.remove(this.heartHalo, this.heartCore); hg.add(this.heartHalo, this.heartCore); tg.add(hg);
    this.heartAt = null;
  }
  updateHeart(dt, g, time) {
    const m = g?.mission, at = m?.need === 'heart' ? m.heart : null, hg = this.heartG;
    if (at !== this.heartAt) {
      const sp = at && this.beaconSpots[at];
      if (sp) {
        const to = V(sp[0], sp[1], sp[2] + 42);
        if (hg.visible) this.fx.arc(hg.position.clone(), to, 0xd8c0ff, 0.35, 14);
        hg.position.copy(to); this.flash(to, 0xb080ff, 120, 0.4);
      }
      this.heartAt = at; hg.visible = !!sp;
    }
    if (!hg.visible) return;
    // a heartbeat: two quick pulses a beat; it flickers in its last second before it hops
    const ph = (time * 1.3) % 1, beat = Math.exp(-ph * 12) + (ph > 0.2 ? 0.7 * Math.exp(-(ph - 0.2) * 12) : 0);
    const warn = (m.hopT ?? HEART_HOP) < 1 ? (Math.sin(time * 40) > 0 ? 1 : 0.35) : 1;
    hg.scale.setScalar(1 + beat * 0.35);
    this.heartCore.material.opacity = (0.75 + 0.25 * beat) * warn; this.heartHalo.material.opacity = (0.45 + 0.4 * beat) * warn;
    hg.position.y += Math.sin(time * 2) * 0.15;
    if (Math.random() < dt * 3) this.fx.arc(hg.position.clone(), hg.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 50, -40, (Math.random() - 0.5) * 50)), 0xc8a8ff, 0.15, 8);
  }
  // a strike on the heart: Cinder breathes fire at the storm over the back wall
  heartHit() {
    this.startJet(new THREE.Vector3(262, 250, -985), false);
    this.flash(this.heartG.position.clone(), 0xffffff, 140, 0.4);
    this.fx.emit(this.heartG.position.clone(), { n: 30, color: 0xd0b0ff, speed: 220, life: 0.7, size: 5 });
  }

  // ---- the ending: the storm breaks, the clocks start, Cinder catches the last ball in his claw
  // and Isadora steps out of the grimoire in a column of light
  ending() {
    this.endT = 0;
    if (!this.isadora) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 512;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.shadowColor = '#fff'; x.shadowBlur = 18;
      // a figure in a long flared coat and a tall hat with goggles, holding a staff topped by a gear
      x.beginPath(); x.moveTo(128, 150); x.bezierCurveTo(96, 160, 88, 220, 84, 300); x.bezierCurveTo(78, 380, 52, 450, 40, 500);
      x.lineTo(216, 500); x.bezierCurveTo(204, 450, 178, 380, 172, 300); x.bezierCurveTo(168, 220, 160, 160, 128, 150); x.fill();
      x.beginPath(); x.ellipse(128, 118, 26, 32, 0, 0, Math.PI * 2); x.fill();                      // head
      x.beginPath(); x.ellipse(128, 86, 60, 10, 0, 0, Math.PI * 2); x.fill();                       // hat brim
      x.fillRect(102, 28, 52, 60);                                                                   // hat crown
      x.beginPath(); x.ellipse(116, 70, 9, 9, 0, 0, Math.PI * 2); x.ellipse(140, 70, 9, 9, 0, 0, Math.PI * 2); x.fill(); // goggles on the hat
      x.beginPath(); x.moveTo(92, 170); x.lineTo(56, 250); x.lineTo(66, 256); x.lineTo(102, 190); x.fill();   // arm to the staff
      x.fillRect(46, 120, 8, 380);                                                                   // staff
      x.beginPath(); x.arc(50, 110, 20, 0, Math.PI * 2); x.fill();                                   // gear head
      x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(50, 110, 8, 0, Math.PI * 2); x.fill();
      x.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; x.fillRect(50 + Math.cos(a) * 22 - 4, 110 + Math.sin(a) * 22 - 4, 8, 8); }
      x.beginPath(); x.moveTo(164, 170); x.lineTo(200, 120); x.lineTo(208, 126); x.lineTo(174, 190); x.fill();   // the other arm raised
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color: 0xffe6b0, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      sp.center.set(0.5, 0); sp.userData.noShadow = true; this.tg.add(sp); this.isadora = sp;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: sp.material.map, color: 0xffb860, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      halo.center.set(0.5, 0.02); halo.userData.noShadow = true; this.tg.add(halo); this.isadoraHalo = halo;
      const col = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.softDot(), color: 0xffd890, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      col.center.set(0.5, 0.15); col.userData.noShadow = true; this.tg.add(col); this.lightCol = col;
      this.caught = new THREE.Mesh(this.ballGeo, this.ballMat); this.tg.add(this.caught);
    }
    const vault = L.SAUCERS.find((q) => q.id === 'vault');
    this.catchFrom = V(vault.x, vault.y, 13.5);
    this.flash(new THREE.Vector3(262, 250, -980), 0xffffff, 520, 1.2);
    this.snort(true);
    this.strikes = 0;   // the great clock strikes twelve (see updateEnding)
  }
  updateEnding(dt, time) {
    if (this.endT == null) { this.clockSpin = Math.max(0, (this.clockSpin ?? 0) - dt * 2); return; }
    const t = (this.endT += dt), ease = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
    // the clocks start: a fast spin that settles back to real time
    this.clockSpin = 9 * Math.max(0, 1 - t / 5); this.clockOff = (this.clockOff ?? 0) + this.clockSpin * dt;
    // the last ball flies from the Vault into Cinder's claw
    const claw = this.dragonMesh ? this.cinderPoint(-0.45, 0.04, -0.42) : V(-120, 700, 120);
    const k = ease(t / 1.4), P = this.caught.position.lerpVectors(this.catchFrom, claw, k); P.y += Math.sin(k * Math.PI) * 160;
    this.caught.visible = t < 9.5;
    // Isadora rises from the open book in a column of light, then fades as the workshop wakes
    const bp = this.book.position, rise = ease((t - 1.4) / 2.4), fade = 1 - ease((t - 9) / 1.5);
    this.isadora.position.set(bp.x, bp.y + 4, bp.z);
    this.isadora.scale.set(70 * rise, 140 * rise, 1);
    this.isadora.material.opacity = Math.min(1, rise * 1.3) * fade * (0.9 + 0.1 * Math.sin(time * 6));
    this.isadoraHalo.position.copy(this.isadora.position); this.isadoraHalo.scale.set(80 * rise, 150 * rise, 1);
    this.isadoraHalo.material.opacity = this.isadora.material.opacity * 0.4;
    this.lightCol.position.set(bp.x, bp.y, bp.z);
    this.lightCol.scale.set(90, 420 * ease((t - 1) / 1.2), 1);
    this.lightCol.material.opacity = (ease((t - 1) / 1.2) * (1 - 0.7 * ease((t - 3) / 1.5))) * fade * 0.8;
    if (t > 1 && t < 8 && Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 30;
      this.fx.emit(new THREE.Vector3(bp.x + Math.cos(a) * r, bp.y + Math.random() * 60, bp.z + Math.sin(a) * r), { n: 1, color: Math.random() < 0.5 ? 0xfff0c0 : 0xffc860, speed: 30, up: 1, life: 1.6, gravity: -30, size: 6, drag: 0.6, alpha: 0.9 });
    }
    // twelve strikes of the great clock, one every 0.45 s: a gold ring and a flash at its face each time
    if (this.strikes < 12 && t > 0.6 + this.strikes * 0.45) {
      this.strikes++;
      const cp = this.tg.worldToLocal(this.clock.getWorldPosition(new THREE.Vector3()));
      this.flash(cp, 0xffd890, 200 + this.strikes * 12, 0.35);
      this.fx.shockwave(cp.clone(), 0xffd070, 140, 0.6);
      if (this.strikes === 12) this.fx.emit(cp, { n: 90, color: 0xffe0a0, speed: 260, up: 0.4, life: 1.6, gravity: 60, size: 7, drag: 0.6, alpha: 1 });
      this.onStrike?.(this.strikes);
    }
    if (t > 3.6 && !this.endRoar) { this.endRoar = true; this.snort(true); this.snort(true); }
    if (t > 11) { this.endT = null; this.endRoar = false; this.isadora.material.opacity = 0; this.isadoraHalo.material.opacity = 0; this.lightCol.material.opacity = 0; this.caught.visible = false; }
  }
  // ---- Cinder grows with the chapters (Stage B: "Cinder, the dragon guardian"). The model is one
  // mesh, so its head, neck and wings are moved in the vertex shader: in Cinder's frame (x along
  // the body, head at -x; y across, centred; z up) the head and neck turn about the neck base, and
  // each wing turns outward about the back. Eyes (I), chest gears (IV) and the wing ball save glow
  // in the fragment shader. Points on him (snout, claw) follow the same head turn in cinderPoint.
  rigDragon(m) {
    const U = (this.dragonU = { uYaw: { value: 0 }, uPitch: { value: 0 }, uWing: { value: 0 }, uEyes: { value: 0 }, uChest: { value: 0 }, uWingGlow: { value: 0 }, uTime: { value: 0 },
      uJaw: { value: 0 }, uBreath: { value: 0 }, uTail: { value: 0 }, uRoll: { value: 0 }, uBlink: { value: 0 }, uCharge: { value: 0 }, uGear: { value: 0 }, uJawLine: { value: new THREE.Vector4(-0.97, 0.327, -0.72, 0.382) } });
    // the jaw: his skin is cut free along the line A-B of his lips (see cutJaw: aJaw = 1 on the jaw),
    // and a mouth is built behind it (aMouth = 1). The jaw turns down about B, the corner of the mouth; uJaw 0..1 = shut..wide open
    const VERT = `uniform float uYaw, uPitch, uWing, uJaw, uBreath, uTail, uRoll; uniform vec4 uJawLine;
      attribute float aJaw, aMouth;
      varying vec3 vCinderP; varying float vMouth;
      vec2 cRot(vec2 v, float a) { float s = sin(a), c = cos(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
      float cHeadW(vec3 c) { return (1.0 - smoothstep(-0.68, -0.42, c.x)) * smoothstep(-0.12, 0.05, c.z); }
      float cWingW(vec3 c) { return smoothstep(0.22, 0.34, c.z) * smoothstep(-0.34, -0.2, c.x) * smoothstep(0.03, 0.08, abs(c.y)); }
      vec3 cXf(vec3 pc, vec3 v, float isPos, float wj) {
        float wh = cHeadW(pc), ww = cWingW(pc), s = pc.y < 0.0 ? -1.0 : 1.0;
        // breathing: his chest swells about the axis of his body
        float wb = smoothstep(-0.45, -0.3, pc.x) * (1.0 - smoothstep(0.35, 0.5, pc.x)) * smoothstep(-0.3, -0.15, pc.z) * (1.0 - smoothstep(0.15, 0.3, pc.z));
        v.yz *= 1.0 + uBreath * 0.03 * wb * isPos;
        // the tail (curled on the ground behind him) sways from its root
        float wt = smoothstep(0.5, 0.85, pc.x) * (1.0 - smoothstep(-0.05, 0.08, pc.z));
        vec3 troot = vec3(0.55, 0.0, -0.05) * isPos;
        vec3 tl = v - troot; tl.xy = cRot(tl.xy, uTail * wt); v = tl + troot;
        vec3 hinge = vec3(uJawLine.z, 0.0, uJawLine.w) * isPos;
        vec3 j = v - hinge; j.xz = cRot(j.xz, max(uJaw, 0.0) * 0.42 * wj); v = j + hinge;
        vec3 neck = vec3(-0.42, 0.0, 0.12) * isPos;
        vec3 q = v - neck;
        q.xz = cRot(q.xz, uPitch * wh);
        q.yz = cRot(q.yz, uRoll * wh);
        q.xy = cRot(q.xy, uYaw * wh);
        q += neck;
        vec3 root = vec3(0.0, s * 0.08, 0.25) * isPos;
        vec3 r = q - root;
        r.yz = cRot(r.yz, -uWing * ww * s);
        return r + root;
      }
      vec3 cIn(vec3 p) { return vec3(p.x, p.y + 0.26, -p.z); }
      vec3 cOut(vec3 c) { return vec3(c.x, c.y * ${CINDER_WIDE.toFixed(3)} - 0.26, -c.z); }
      vec3 cDir(vec3 d) { return vec3(d.x, d.y, -d.z); }
`;
    const GLOW = `{
        vec3 c = vec3(vCinderP.x, vCinderP.y + 0.26, -vCinderP.z);
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        float ed = distance(vec3(c.x, abs(c.y), c.z), vec3(-0.828, 0.064, 0.468));
        float eye = 1.0 - smoothstep(0.016, 0.042, ed);
        // the blink: a lid comes down over the eye from above
        float lid = step(0.468 + 0.046 - 0.095 * uBlink, c.z) * (1.0 - smoothstep(0.038, 0.05, ed)) * step(0.01, uBlink);
        diffuseColor.rgb *= 1.0 - 0.45 * lid;
        totalEmissiveRadiance += uEyes * eye * (1.0 - lid) * vec3(0.12, 0.62, 1.0) * mix(1.0, 0.6, smoothstep(0.02, 0.0, ed));   // a cyan glow with a dimmer core, kept near the bloom threshold so it never flares white
        float ch = 1.0 - smoothstep(0.6, 1.0, length(vec2((c.x + 0.05) / 0.45, (c.z - 0.02) / 0.18)));
        totalEmissiveRadiance += uChest * ch * smoothstep(0.12, 0.4, lum) * (0.5 + 0.5 * sin(uTime * 3.0 + c.x * 14.0)) * vec3(1.0, 0.45, 0.1) * 0.9;
        // the clockwork in his flanks turns with the reactor's charge: spokes of light run round his gears
        vec2 g1 = vec2(c.x + 0.29, c.z + 0.01), g2 = vec2(c.x - 0.34, c.z + 0.04), g3 = vec2(c.x + 0.01, c.z + 0.08);
        float r1 = length(g1), r2 = length(g2), r3 = length(g3);
        float sp = max(max((1.0 - smoothstep(0.08, 0.105, r1)) * smoothstep(0.02, 0.04, r1) * smoothstep(0.4, 1.0, sin(atan(g1.y, g1.x) * 8.0 - uGear)),
                           (1.0 - smoothstep(0.07, 0.095, r2)) * smoothstep(0.02, 0.04, r2) * smoothstep(0.4, 1.0, sin(atan(g2.y, g2.x) * 8.0 + uGear))),
                           (1.0 - smoothstep(0.045, 0.065, r3)) * smoothstep(0.01, 0.025, r3) * smoothstep(0.4, 1.0, sin(atan(g3.y, g3.x) * 6.0 + uGear * 1.6)));
        totalEmissiveRadiance += uCharge * sp * step(0.1, abs(c.y)) * smoothstep(0.08, 0.35, lum) * vec3(1.0, 0.5, 0.12) * 1.6;
        float wg = smoothstep(0.22, 0.34, c.z) * smoothstep(-0.34, -0.2, c.x) * smoothstep(0.03, 0.08, abs(c.y));
        totalEmissiveRadiance += uWingGlow * wg * vec3(1.0, 0.6, 0.2) * (0.5 + 2.5 * lum);
        if (vMouth > 0.5) {   // inside the mouth: dark and wet, the heat of his furnace deep at the corners
          float deep = smoothstep(uJawLine.x, uJawLine.z, c.x), lat = abs(c.y);
          // the upper jaw shades the inside: darker the less he opens
          float occ = mix(0.3, 0.75, smoothstep(0.2, 1.0, uJaw));
          vec3 col = vMouth < 1.5 ? vec3(0.06, 0.014, 0.012) * (0.7 + 0.3 * sin(c.x * 260.0))  // palate, ridged
                   : vMouth < 2.5 ? vec3(0.085, 0.02, 0.018) * occ                                // tongue
                   : vMouth < 3.5 ? vec3(0.02, 0.005, 0.004)                                      // cheeks, in shadow
                   : vec3(0.01, 0.002, 0.002);                                                    // the throat
          diffuseColor.rgb = col * (1.0 - 0.7 * deep);
          metalnessFactor = 0.0; roughnessFactor = 0.75;
          totalEmissiveRadiance = vec3(1.0, 0.3, 0.05) * (vMouth > 3.5 ? 0.9 : 0.25 * deep * deep) * (0.85 + 0.15 * sin(uTime * 7.0)) * smoothstep(0.05, 0.4, uJaw);
        }
      }`;
    m.traverse((o) => {
      if (!o.isMesh) return;
      this.dragonMesh = o;
      o.geometry = cutJaw(o.geometry, U.uJawLine.value);
      o.geometry.computeBoundingSphere(); o.geometry.boundingSphere.radius *= CINDER_WIDE;   // the shader widens him
      const mat = o.material;
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = VERT + sh.vertexShader
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = cDir(cXf(cIn(position), cDir(objectNormal), 0.0, aJaw)); objectNormal.y /= ' + CINDER_WIDE.toFixed(3) + ';')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCinderP = position; vMouth = aMouth; transformed = cOut(cXf(cIn(position), cIn(position), 1.0, aJaw));');
        sh.fragmentShader = 'uniform float uEyes, uChest, uWingGlow, uTime, uJaw, uBlink, uCharge, uGear; uniform vec4 uJawLine;\nvarying vec3 vCinderP; varying float vMouth;\n' + sh.fragmentShader
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + GLOW)
          .replace('#include <opaque_fragment>', 'if (vMouth > 0.5) outgoingLight = totalEmissiveRadiance + (outgoingLight - totalEmissiveRadiance) * 0.4;\n#include <opaque_fragment>');
      };
      mat.customProgramCacheKey = () => 'cinder';
      mat.needsUpdate = true;
    });
    this.headYaw = 0; this.headPitch = 0; this.rise = 0; this.wingGlow = 0;
    this.jaw = 0; this.roarT = 0; this.voice = 0; this.talker = null;
    this.breathPh = 0; this.blinkT = 3; this.blinkAt = null; this.lash = 0; this.flickT = 5; this.flick = 0; this.gearA = 0; this.roll = 0; this.listen = 0;
  }
  // the voice he is hearing (main.js, every frame) and a roar (the jaw opens wide)
  hear(level, who) {
    if (this.talker === 'Cinder' && who !== 'Cinder') this.snort();   // a breath of steam when he finishes speaking
    this.voice = level; this.talker = who;
  }
  roar(delay = 0) { this.roarWait = delay; }
  // his tail lashes (a drain, a roar)
  twitch() { this.lash = 1; }
  // a point on Cinder (his own frame, see rigDragon) as it is now, in table-group coordinates
  cinderPoint(x, y, z, out = new THREE.Vector3()) {
    const U = this.dragonU, ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const w = (1 - ss(-0.68, -0.42, x)) * ss(-0.12, 0.05, z);
    const rot = (a, b, ang) => [a * Math.cos(ang) - b * Math.sin(ang), a * Math.sin(ang) + b * Math.cos(ang)];
    let qx = x + 0.42, qy = y, qz = z - 0.12;
    [qx, qz] = rot(qx, qz, U.uPitch.value * w);
    [qy, qz] = rot(qy, qz, U.uRoll.value * w);
    [qx, qy] = rot(qx, qy, U.uYaw.value * w);
    out.set(qx - 0.42, qy * CINDER_WIDE - 0.26, -(qz + 0.12));
    this.dragonMesh.updateWorldMatrix(true, false);
    return this.tg.worldToLocal(this.dragonMesh.localToWorld(out));
  }
  // where Cinder's snout is now (the tip of the model, it turns with his head)
  // wide screens: the giant behind the Annex; phones: closer and bigger (see dragonPoses)
  setDragonPose(portrait) {
    this.dragonPortrait = !!portrait;
    const m = this.dragon, P = this.dragonPoses?.[portrait ? 'phone' : 'wide'];
    if (!m || !P) return;
    m.position.copy(P.p); m.rotation.y = P.r; m.scale.setScalar(P.s); this.dragonBase = P.p.y;
    m.updateMatrixWorld(true);
  }
  dragonSnout() { return this.dragonMesh ? this.cinderPoint(-1, 0.014, 0.358) : null; }
  // world points that frame Cinder's head and chest, for the camera
  cinderFocus() { return [[-0.9, 0, 0.4], [-0.35, 0, 0]].map(([x, y, z]) => this.tg.localToWorld(this.cinderPoint(x, y, z))); }
  // the angles (yaw, pitch) that point Cinder's head at a world point
  cinderAim(world) {
    const p = world.clone().applyMatrix4(this._dInv.copy(this.dragonMesh.matrixWorld).invert());
    const dx = p.x + 0.42, dy = (p.y + 0.26) / CINDER_WIDE, dz = -p.z - 0.12;
    return [Math.atan2(-dy, -dx), Math.atan2(-dz, Math.hypot(dx, dy))];
  }
  updateCinder(dt, g, time) {
    const U = this.dragonU; if (!U || !this.dragonMesh) return;
    const W = this.wake, k = W.k;
    U.uTime.value = time;
    // the jaw: with his own voice (its loudness, quick to open and a little slower to close), wide on a roar
    if (this.roarWait != null && (this.roarWait -= dt) <= 0) { this.roarWait = null; this.roarT = 1.3; this.lash = 1; this.snort(true); }
    this.roarT = Math.max(0, this.roarT - dt);
    const talk = this.talker === 'Cinder' ? Math.min(1, Math.max(0, (this.voice - 0.02) / 0.38)) : 0;
    const roar = this.roarT > 0 ? Math.min(1, this.roarT * 3, (1.3 - this.roarT) * 6 + 0.3) : 0;
    const want = Math.max(talk * 0.6, roar);
    this.jaw += (want - this.jaw) * Math.min(1, dt * (want > this.jaw ? 28 : 14));
    U.uJaw.value = this.jaw;
    const busy = !!(g?.multiball || g?.mission?.finale || this.endT != null);
    // breathing: slow and deep at rest, quicker when the table goes wild; some breaths out are a puff of steam
    const ph0 = this.breathPh;
    this.breathPh = (this.breathPh + dt * (busy ? 0.42 : 0.2) * Math.PI * 2) % (Math.PI * 2);
    U.uBreath.value = Math.sin(this.breathPh) * (busy ? 1.3 : 1);
    if (ph0 < Math.PI && this.breathPh >= Math.PI && k[0] > 0.5 && Math.random() < 0.45) this.nostrils(false);
    // blinking, now and then twice
    if ((this.blinkT -= dt) <= 0) { this.blinkT = 2.5 + Math.random() * 4.5; this.blinkAt = 0; this.blink2 = Math.random() < 0.25; }
    if (this.blinkAt != null) {
      const t = (this.blinkAt += dt), one = (t) => (t < 0 ? 0 : t < 0.07 ? t / 0.07 : t < 0.1 ? 1 : t < 0.2 ? 1 - (t - 0.1) / 0.1 : 0);
      U.uBlink.value = Math.max(one(t), this.blink2 ? one(t - 0.26) : 0);
      if (t > 0.5) this.blinkAt = null;
    } else U.uBlink.value = 0;
    // the tail sways, and lashes when something happens
    this.lash = Math.max(0, this.lash - dt * 0.9);
    U.uTail.value = Math.sin(time * 0.55) * 0.07 + Math.sin(time * 1.6 + 1) * 0.025 + this.lash * Math.sin(time * 9) * 0.18;
    // a wing twitches now and then
    if ((this.flickT -= dt) <= 0) { this.flickT = 6 + Math.random() * 8; this.flick = 1; }
    this.flick = Math.max(0, this.flick - dt * 2.5);
    // the clockwork in his flanks turns with the reactor's charge, and races when the Containment is open
    const charge = g?.charge ?? 0;
    this.gearA += dt * (0.4 + 5 * charge + (g?.lockLit ? 3 : 0));
    U.uGear.value = this.gearA;
    const glow = g?.lockLit ? 0.9 + 0.3 * Math.sin(time * 6) : charge * 0.8;
    U.uCharge.value += (glow - U.uCharge.value) * Math.min(1, dt * 3);
    // I: the eyes light and the head follows the ball (or whatever he is busy with)
    this.speakK = (this.speakK ?? 0) + ((this.talker === 'Cinder' ? 1 : 0) - (this.speakK ?? 0)) * Math.min(1, dt * 3);
    U.uEyes.value = k[0] * (0.8 + 0.2 * Math.sin(time * 2.3)) + W.pop[0] + this.speakK * 0.6 + (this.stirK ?? 0) * (0.8 + 0.2 * Math.sin(time * 1.3));
    this._dInv ??= new THREE.Matrix4();
    if (!this.headRest) this.headRest = this.cinderAim(this.toWorld(244, 450, 0));
    let look = null;
    if (this.endT != null) look = this.book.getWorldPosition(new THREE.Vector3());
    else if (this.jet && this.jet.t < 1) look = this.tg.localToWorld(this.jet.b.clone());
    else if (this.heartG?.visible) look = this.heartG.getWorldPosition(new THREE.Vector3());
    else if (this.talker === 'Isadora' || this.talker === 'Narrator') look = this.book.getWorldPosition(new THREE.Vector3());   // he listens to the grimoire
    else { const b = this.t.balls.find((q) => q.mode === 'play' || q.mode === 'deck' || q.mode === 'rail'); if (b) look = this.ballMeshes[this.t.balls.filter((q) => q.mode !== 'gone').indexOf(b)]?.getWorldPosition(new THREE.Vector3()); }
    let ty = 0, tp = 0;
    if (look) { const [y, p] = this.cinderAim(look); ty = THREE.MathUtils.clamp(y - this.headRest[0], -0.6, 0.6); tp = THREE.MathUtils.clamp(p - this.headRest[1], -0.4, 0.4); }
    const sp = Math.min(1, dt * (this.jet && this.jet.t < 1 ? 8 : 3));
    this.headYaw += (ty - this.headYaw) * sp; this.headPitch += (tp - this.headPitch) * sp;
    // listening, he tilts his head toward the book
    const hearing = this.talker === 'Isadora' || this.talker === 'Narrator';
    this.listen += ((hearing ? 1 : 0) - this.listen) * Math.min(1, dt * 2.5);
    const kh = Math.max(k[0], this.listen * 0.8);
    U.uYaw.value = this.headYaw * kh; U.uPitch.value = this.headPitch * kh;
    this.roll += ((hearing ? 0.2 : 0) - this.roll) * Math.min(1, dt * 2.5);
    U.uRoll.value = this.roll;
    // IV: the gears in his chest glow like a furnace
    U.uChest.value = k[3] + W.pop[3];
    // VII: a pilot flame flickers at his snout
    if (this.pages[6] && Math.random() < dt * 16) {
      const p = this.dragonSnout();
      this.fx.emit(p, { n: 1, color: Math.random() < 0.5 ? 0xff8a30 : 0xffd060, speed: 25, up: 0.5, life: 0.45, gravity: -60, size: 9, grow: -8, drag: 1, alpha: 0.9 });
    }
    // VIII: the wings spread (and beat slowly); the finale lifts him over the Annex
    const fin = g?.mission?.finale || this.endT != null;
    this.rise += ((fin ? 1 : 0) - this.rise) * Math.min(1, dt * 1.2);
    U.uWing.value = k[7] * (0.75 + 0.12 * Math.sin(time * 1.4)) + this.rise * (0.25 + 0.15 * Math.sin(time * 2.6)) + W.pop[7] * 0.3 + (this.flick > 0 ? Math.sin((1 - this.flick) * Math.PI) * 0.12 : 0);
    this.dragon.position.y += this.rise * 80;
    // the wing ball save
    this.wingGlow = Math.max(0, this.wingGlow - dt * 0.7);
    U.uWingGlow.value = this.wingGlow;
  }
  // Cinder's wing saves a ball from an outlane
  wingSave(side) {
    this.wingGlow = 1.6;
    const p = side === 'left' ? V(24, 262, 12) : V(464, 262, 12);
    this.fx.emit(p, { n: 34, color: 0xffc860, speed: 160, up: 0.9, life: 1.0, gravity: 30, size: 6, drag: 0.6, alpha: 0.95 });
    this.flash(p, 0xffc860, 110, 0.5);
  }
  snort(big = false) { this.nostrils(true, big); }
  // steam from his nostrils: a soft breath, a snort or (big) a burst
  nostrils(snort, big = false) {
    if (!this.dragonMesh) return;
    for (const sd of [-1, 1]) {
      // (a puff starts just in front of the nostril: a point inside his snout would hide the whole sprite)
      const p = this.cinderPoint(-1.02, sd * 0.045, 0.385), q = this.cinderPoint(-1.12, sd * 0.07, 0.35);
      const dir = q.sub(p).normalize();
      // (sizes in u: a tenth of his head, so the clouds keep to his scale on any pose)
      const u = p.distanceTo(this.cinderPoint(-0.92, sd * 0.045, 0.385));   // a tenth of his head, in table units
      // (steam with fire in it: a breath shows a few sparks, a snort a lick of flame, a big one a gout of fire)
      if (!snort) {
        this.fx.emit(p, { n: 5, dir, spread: 0.3, color: 0xd8d4cc, speed: u * 2.6, life: 1.6, gravity: u * 0.8, size: u * 0.8, grow: u * 2.4, drag: 1.3, alpha: 0.075, jitter: u * 0.15 });
        this.fx.emit(p, { n: 2, dir, spread: 0.35, color: Math.random() < 0.5 ? 0xff7a20 : 0xffc040, speed: u * 3, life: 0.6, gravity: -u * 1.5, size: u * 0.25, drag: 1, alpha: 1, jitter: u * 0.1 });
      } else {
        this.fx.emit(p, { n: big ? 22 : 13, dir, spread: 0.45, color: 0xe4e0d8, speed: u * (big ? 9 : 6), life: big ? 2.3 : 1.8, gravity: u * 1.2, size: u * (big ? 1.5 : 1.2), grow: u * (big ? 5.5 : 3.8), drag: 1.2, alpha: big ? 0.085 : 0.075, jitter: u * 0.2 });
        this.fx.emit(p, { n: big ? 26 : 14, dir, spread: 0.3, color: 0xff5a10, speed: u * (big ? 11 : 8), life: big ? 0.9 : 0.7, gravity: -u * 2, size: u * (big ? 1 : 0.7), grow: u * 1.8, drag: 1.4, alpha: 0.95, jitter: u * 0.12 });
        this.fx.emit(p, { n: big ? 10 : 5, dir, spread: 0.25, color: 0xffc040, speed: u * (big ? 8 : 6), life: big ? 0.6 : 0.45, gravity: -u * 2, size: u * (big ? 0.6 : 0.45), grow: u, drag: 1.4, alpha: 1, jitter: u * 0.1 });
      }
    }
  }
  // a chapter's acts as they go: act(s) is 1 once step s is done, its share while it runs, 0 before
  // (null when that chapter is not being played)
  // a machine's model can light up from within: its own texture glows in `color` (see the auras in updateWake)
  liveGlow(key, model, color) {
    const mats = ((this.liveMats ??= {})[key] = []);
    model.traverse((o) => {
      if (!o.isMesh || !o.material?.isMeshStandardMaterial) return;
      o.material = o.material.clone(); o.material.emissive = new THREE.Color(color);
      if (o.material.map && !o.material.emissiveMap) o.material.emissiveMap = o.material.map;
      o.material.emissiveIntensity = 0; mats.push(o.material);
    });
  }
  setLive(key, k) { for (const mt of this.liveMats?.[key] ?? []) mt.emissiveIntensity = k; }
  act(g, id) {
    const m = g?.mission;
    if (!m || m.id !== id) return null;
    return (st) => (m.stepI > st ? 1 : m.stepI === st ? m.got / m.count : 0);
  }
  updateWake(dt, time, g) {
    const W = this.wake;
    for (let i = 0; i < 8; i++) { W.k[i] += ((this.pages[i] ? 1 : 0) - W.k[i]) * Math.min(1, dt * 2); W.pop[i] = Math.max(0, W.pop[i] - dt * 0.6); }
    const [k1, k2, k3, k4, , k6, k7] = W.k;
    // I
    if (this.dragon) this.dragon.position.y = this.dragonBase + Math.sin(this.breathPh ?? 0) * (0.5 + 0.7 * k1);   // he rises a little with each breath (see updateCinder)
    // the astrolabe: the faster it spins the brighter it burns gold (any time); awake (page I) it keeps
    // turning quickly by itself under a pale, flickering ghost-light
    const spinK = Math.min(1, Math.max(0, (Math.abs(this.spinVel) - 4) / 20));
    this.astroGlow.material.opacity = Math.min(1, spinK * 1.6) + W.pop[0];
    this.astroGlow.scale.setScalar(70 + 130 * spinK);
    const ghost = k1 * (0.72 + 0.16 * Math.sin(time * 2.3) + 0.1 * Math.sin(time * 7.1 + Math.sin(time * 1.3) * 2));
    this.astroGhost.material.opacity = ghost * (1 - 0.5 * spinK);
    this.astroGhost.scale.setScalar(115 + 14 * Math.sin(time * 1.7));
    this.astroPlateM.emissive.copy(this.ghostCol).lerp(this.goldCol, spinK);
    this.astroPlateM.emissiveIntensity = ghost * 1.4 + spinK * 2.2;
    this.astroPlateM.opacity = 0.55 + 0.3 * Math.max(spinK, k1 * 0.5);
    // II
    const fl = 0.85 + 0.1 * Math.sin(time * 7.3) + 0.06 * Math.sin(time * 13.1);
    // (while chapter II is played: the bellows (coils) heat the furnace, the fire carried up the ramp
    // flares the tube and lights the bottles)
    const fire = this.act(g, 'fire');
    const kf = Math.max(k2, fire ? 0.12 + 0.5 * fire(0) + 0.38 * fire(1) : 0);
    this.tubeFlare = Math.max(0, this.tubeFlare - dt * 0.8);
    this.furnaceGlow.material.opacity = kf * 0.55 * fl + W.pop[1];
    this.furnaceLight.intensity = (kf * fl + W.pop[1] * 2) * 2400;
    this.rampTubeM.emissiveIntensity = kf * 1.2 * fl + W.pop[1] * 3 + this.tubeFlare * 3;
    this.rampTubeM.opacity = (this.lite ? 0.3 : 0.14) + kf * 0.14;
    this.bottleGlow.value = 0.3 + 0.7 * Math.max(k2, fire ? fire(1) : 0) + this.tubeFlare * 0.6;
    // (the bellows build the boiler's pressure: it glows red-hot, rattles and leaks steam, until it blows)
    this.updateBoiler(dt, time, fire ? (fire(0) < 1 ? fire(0) : 0.15) : k2 > 0.5 ? 0.2 : 0);   // (awake, it stays warm and rumbles softly)
    this.updateFireball(dt);
    this.updateAlive(dt, time, g);
    // I: as the lesson's lanes are found, Cinder stirs: his eyes glow faintly
    const wind = this.act(g, 'wind');
    this.stirK = wind ? 0.06 + 0.3 * wind(0) : 0;
    // III: frozen until its page is back, then it eases into its turn
    // (chapter III: the orbit mouths stay frosted until the spinner thaws them; the orrery, frosted
    // too, turns a little faster with each orbit and runs free when the planets align)
    const frost = this.act(g, 'frost');
    // (each orbit doubles the orrery's spin: slow, fast, a blur; it stays a blur until the planets align)
    const orrT = frost ? (frost(0) < 1 ? 0 : 0.6 * 2 ** Math.round(5 * frost(1))) : k3;
    W.orr = (W.orr ?? 0) + (orrT - (W.orr ?? 0)) * Math.min(1, dt * (orrT > W.orr ? 2.5 : 1.2));
    this.updateOrreryFx(dt, time, W.orr, !!frost);
    this.frostK += ((frost ? 1 - frost(0) : 0) - this.frostK) * Math.min(1, dt * 3);
    this.frostOK += ((frost ? 1 - frost(1) : 0) - this.frostOK) * Math.min(1, dt * 3);
    for (const f of this.frost) { f.material.opacity = this.frostK * (0.85 + 0.1 * Math.sin(time * 2.1)); f.material.rotation = time * 0.05; }
    if (this.orreryModel) { this.frostOrr.position.copy(this.tg.worldToLocal(this.orreryModel.getWorldPosition(new THREE.Vector3()))); this.frostOrr.position.y += 28; }
    this.frostOrr.material.opacity = this.frostOK * (0.8 + 0.1 * Math.sin(time * 1.7));
    if (this.frostK > 0.05 && Math.random() < dt * 10 * this.frostK) {
      const f = this.frost[Math.random() < 0.5 ? 0 : 1].position;
      this.fx.emit(f.clone().add(new THREE.Vector3((Math.random() - 0.5) * 50, 4, (Math.random() - 0.5) * 50)), { n: 1, color: 0xe8f8ff, speed: 12, up: 0.8, life: 1.1, gravity: -6, size: 3, alpha: 0.85 });
    }
    // IV
    this.rosette.visible = k4 > 0.02;
    this.rosette.scale.setScalar(Math.min(1, k4 * 1.15) * (1 + W.pop[3] * 0.5));
    this.rosette.rotation.z = Math.sin(time * 1.3) * 0.18 + Math.sin(time * 9) * 0.12 * W.pop[3];   // (it swings on its ribbon)
    // the machines' glows (see buildWake): a chapter's own glow follows its acts; awake, it breathes
    const au = this.auras, breathe = (i, f) => W.k[i] * (0.65 + 0.12 * Math.sin(time * f + i)) + W.pop[i];
    const prog = (id) => { const a = this.act(g, id); if (!a) return 0; const n = g.mission.steps.length; let sum = 0; for (let i = 0; i < n; i++) sum += a(i); return 0.12 + 0.7 * (sum / n); };
    const orrK = frost ? Math.min(1, W.orr / 10) : 0;   // III: brighter the faster the orrery turns
    if (this.orreryModel) { au.orr.position.copy(this.orreryPoint()); au.orr.position.y += 10; }
    const kOrr = Math.max(orrK, breathe(2, 1.3)), kBook = Math.max(prog('ink'), breathe(4, 1.1)), kVat = Math.max(prog('potion'), breathe(5, 1.4)), kCore = Math.max(prog('reactor'), breathe(7, 1.8));
    au.orr.material.opacity = kOrr * 0.55; au.orr.scale.setScalar(110 + 60 * orrK + 6 * Math.sin(time * 2.2));
    this.setLive('orr', kOrr * 1.1);
    au.ros.material.opacity = breathe(3, 1.6) * 0.9;
    // V: awake, the grimoire glows ghostly like the astrolabe: a pale blue light that flickers and never settles
    // (while the Ink Trial is played it glows its own ink-blue, rising with each act)
    const inkOn = !!this.act(g, 'ink'), bookGhost = inkOn ? 0 : W.k[4] * (0.75 + 0.16 * Math.sin(time * 2.1) + 0.1 * Math.sin(time * 6.3 + Math.sin(time * 1.1) * 2));
    au.book.material.color.copy(inkOn ? this.inkBlue : this.ghostCol);
    au.book.material.opacity = Math.max(kBook * 0.6, bookGhost * 0.8); au.book.scale.setScalar(130 + 14 * Math.sin(time * 1.5));
    for (const mt of this.liveMats?.book ?? []) mt.emissive.copy(inkOn ? this.inkBlue : this.ghostCol);
    this.setLive('book', Math.max(kBook * 0.9, bookGhost * 1.1));
    if (bookGhost > 0.3 && Math.random() < dt * 8) {   // ghost wisps lift off its pages
      const q = this.tg.worldToLocal(this.book.getWorldPosition(new THREE.Vector3()));
      this.fx.emit(q.add(new THREE.Vector3((Math.random() - 0.5) * 50, 6, (Math.random() - 0.5) * 30)), { n: 1, color: Math.random() < 0.5 ? 0x7fd8ff : 0xd8f4ff, speed: 10, up: 1, life: 1.8, gravity: -16, size: 9, grow: 12, drag: 0.6, alpha: 0.5 });
    }
    au.vat.material.color.copy(this.vatCol);
    au.vat.material.opacity = kVat * 0.7; this.setLive('vat', kVat * 0.6);
    for (const mt of this.liveMats?.vat ?? []) mt.emissive.copy(this.vatCol);
    au.core.material.opacity = kCore * 0.6; this.setLive('core', kCore * 0.5);
    // VI: the hidden writing breathes in and out, turning slowly
    this.hiddenInk.visible = k6 > 0.02;
    this.hiddenInk.material.opacity = k6 * (0.32 + 0.14 * Math.sin(time * 1.4)) + W.pop[5] * 0.8;
    this.hiddenInk.rotation.y = time * 0.05;
    // VII: until the lanterns relight they sputter and dim
    const sput = Math.sin(time * 1.9 + Math.sin(time * 5.3) * 2) > 0.9 ? 0.1 : 0.45 + 0.2 * Math.sin(time * 11.3) * Math.sin(time * 3.7);
    // the lanterns burn steady once lit: by the shots beside them in chapter II, for good
    // with page II, and again with page VII after the Still has put them out
    // (chapter VII: the Still has put them all out, down to a faint ember, until the lantern step)
    const dark = this.act(g, 'dark');
    const lit = (fire || dark) && g.mission.need === 'tour' ? g.mission.done.map((s) => LANTERN_OF[s]) : dark && dark(1) === 1 ? [0, 1, 2] : [];
    for (let i = 0; i < 3; i++) {
      const sp = (dark ? 0.25 : 1) * (Math.sin(time * (1.9 + i * 0.3) + i * 1.7 + Math.sin(time * 5.3 + i) * 2) > 0.9 ? 0.1 : 0.45 + 0.2 * Math.sin(time * (11.3 - i)) * Math.sin(time * 3.7 + i));
      const steady = dark ? (lit.includes(i) ? 1 : 0) : Math.max(k7, k2, lit.includes(i) ? 1 : 0);
      this.lanternPop[i] = Math.max(0, this.lanternPop[i] - dt * 0.8);
      this.lanternKs[i] = steady + (1 - steady) * sp + W.pop[6] + this.lanternPop[i] * 1.5;
    }
  }
  // ---- the awake machines keep living: each chapter won leaves its machine clearly alive (calm between bursts)
  updateAlive(dt, time, g) {
    const k = this.wake.k, m = g?.mission, on = (i, id) => k[i] > 0.5 && m?.id !== id;   // (while its own chapter is played, that chapter drives it)
    const every = (key, lo, hi) => { this.aliveT ??= {}; if ((this.aliveT[key] = (this.aliveT[key] ?? lo) - dt) > 0) return false; this.aliveT[key] = lo + Math.random() * (hi - lo); return true; };
    // I: the astrolabe plate turns on its own and throws gold sparks; Cinder snorts steam now and then
    if (on(0, 'wind')) {
      if (Math.abs(this.spinVel) < 9) this.spinVel += dt * 10 * (this.spinVel < 0 ? -1 : 1);
      if (every('astro', 1.2, 2.2)) this.fx.emit(V(32, 560, 42), { n: 6, color: 0xffc860, speed: 70, up: 0.7, life: 0.8, gravity: 60, size: 3, alpha: 1 });
      if (Math.random() < dt * 9) this.fx.emit(V(32 + (Math.random() - 0.5) * 26, 560 + (Math.random() - 0.5) * 12, 30), { n: 1, color: Math.random() < 0.5 ? 0x7fd8ff : 0xd8f4ff, speed: 10, up: 1, life: 1.8, gravity: -16, size: 9, grow: 12, drag: 0.6, alpha: 0.55 });   // (ghost wisps drift up off it)
      if (every('snort', 7, 12)) this.nostrils(true);
    }
    // II: the boiler chugs: a puff from its chimney like a steam engine, a rivet hisses now and then; embers rise from the furnace
    if (on(1, 'fire')) {
      if (every('chug', 1.1, 1.3)) { this.fx.emit(this.boilerTop, { n: 5, color: 0xe4e0d8, speed: 130, up: 1, spread: 0.2, life: 1.4, gravity: 20, size: 14, grow: 30, drag: 0.8, alpha: 0.3 }); this.boilerChug = 1; }
      if (every('rivet', 4, 7)) this.boilerPuff(0.5);
      if (Math.random() < dt * 3) this.fx.emit(this.furnaceGlow.position, { n: 1, color: Math.random() < 0.5 ? 0xff7a20 : 0xffc040, speed: 30, up: 1, life: 1.6, gravity: -25, size: 3, drag: 0.5, alpha: 1 });
    }
    this.boilerChug = Math.max(0, (this.boilerChug ?? 0) - dt * 5);
    if (this.boilerMats || k[1] > 0.5) this.boiler.scale.set(1 - 0.02 * this.boilerChug, 1 + 0.04 * this.boilerChug, 1 - 0.02 * this.boilerChug);
    // III: the turning planets leave faint star trails
    if (on(2, 'frost') && this.orreryModel && Math.random() < dt * 14) {
      const c = this.orreryPoint(), a0 = this.orreryModel.rotation.y, j = Math.floor(Math.random() * 3), a = a0 * (1 + j * 0.4) + (j * Math.PI * 2) / 3, r = 20 + j * 12;
      this.fx.emit(new THREE.Vector3(c.x + Math.cos(a) * r, c.y + 4 - j * 2, c.z - Math.sin(a) * r), { n: 1, color: [0x8fd0ff, 0xffa060, 0x9be07a][j], speed: 3, life: 0.9, gravity: 0, size: 4, alpha: 0.8 });
    }
    // IV: the rosette swings (see updateWake) and catches the light in gold glints
    if (on(3, 'derby') && every('glint', 2.5, 4)) {
      const p = this.tg.worldToLocal(this.rosette.children[0].getWorldPosition(new THREE.Vector3()));
      this.flash(p, 0xffe0a0, 70, 0.35); this.fx.emit(p, { n: 8, color: 0xffe0a0, speed: 50, life: 0.6, gravity: 30, size: 3, alpha: 1 });
    }
    // V: the grimoire turns a page now and then; the runes burn with small blue flames; the inkwell bubbles
    if (on(4, 'ink')) {
      if (every('page', 5, 9)) this.pageT = 0;
      if (Math.random() < dt * 9) { const i = Math.floor(Math.random() * 3); this.fx.emit(this.spotPoint('rune' + i, 3), { n: 1, dir: new THREE.Vector3(0, 1, 0), spread: 0.3, color: Math.random() < 0.5 ? 0x4a8aff : 0xa0c8ff, speed: 40, life: 0.6, gravity: -40, size: 5, grow: -4, drag: 1, alpha: 1 }); }
      if (every('inkbub', 0.4, 0.9)) this.fx.emit(this.inkwellPos, { n: 2, color: 0x3a70ff, speed: 30, up: 1, life: 0.7, gravity: 60, size: 4, alpha: 0.9 });
    }
    this.updatePageTurn(dt);
    // VI: big bubbles pop in the vat and coloured steam swirls up out of it
    if (on(5, 'potion')) {
      const lv = this.vatLevel ?? 32, r = this.vatR ?? 22, col = this.vatCol.getHex();
      if (every('vatpop', 0.5, 1.1)) { const a = Math.random() * 6.28, q = V(92 + Math.cos(a) * r * 0.5, 92 + Math.sin(a) * r * 0.5, lv + 2); this.fx.emit(q, { n: 10, color: col, speed: 60, up: 0.8, life: 0.6, gravity: 120, size: 4, alpha: 1 }); this.fx.emit(q, { n: 1, color: col, speed: 0, life: 0.35, gravity: 0, size: 14, grow: 20, alpha: 0.6 }); }
      if (Math.random() < dt * 10) { const a = time * 2.4 + Math.random() * 0.4; this.fx.emit(V(92 + Math.cos(a) * r * 0.7, 92 + Math.sin(a) * r * 0.7, lv + 4), { n: 1, dir: new THREE.Vector3(-Math.sin(a) * 0.5, 1, -Math.cos(a) * 0.5), spread: 0.1, color: col, speed: 45, life: 1.8, gravity: -6, size: 6, grow: 14, drag: 0.4, alpha: 0.35 }); }
    }
    // VII: the lanterns burn with tall dancing flames and embers, and pool warm light on the table
    const lit7 = on(6, 'dark');
    if (lit7) for (const q of this.lanternPos) {
      if (Math.random() < dt * 9) this.fx.emit(q.clone().setY(q.y - 6), { n: 1, dir: new THREE.Vector3(0, 1, 0), spread: 0.2, color: Math.random() < 0.5 ? 0xff8a30 : 0xffd060, speed: 45, life: 0.45, gravity: -60, size: 7, grow: -6, drag: 1, alpha: 0.9 });
      if (Math.random() < dt * 0.8) this.fx.emit(q, { n: 1, color: 0xffa040, speed: 20, up: 1, life: 2, gravity: -20, size: 2, alpha: 1 });
    }
    this.updatePools(dt, time, lit7 ? 1 : 0);
    // VIII: the reactor's cage spins like a gyroscope and small arcs jump to the coil bumpers
    if (k[7] > 0.5) this.cage.rotation.x = Math.sin(time * 0.9) * 0.35 * k[7];
    if (on(7, 'reactor') && every('zap8', 2, 4)) { const n = 1 + Math.floor(Math.random() * 2); for (let j = 0; j < n; j++) this.later(j * 0.12, () => this.fx.arc(this.reactorTop(), this.spotPoint('coils', 28 + Math.random() * 10), 0xaad8ff, 0.18, 20)); this.onFx?.('zap'); }
  }
  // V: a page of the grimoire lifts and turns over
  updatePageTurn(dt) {
    if (this.pageT == null) return;
    if (!this.pageM) {
      const geo = new THREE.PlaneGeometry(30, 40).rotateX(-Math.PI / 2).translate(15, 0, 0);
      this.pageM = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf0e2c0, emissive: 0x6a8aff, emissiveIntensity: 0.25, roughness: 0.8, side: THREE.DoubleSide }));
      this.pageM.position.y = 7; this.book.add(this.pageM);
    }
    this.pageT += dt / 0.9;
    const t = Math.min(1, this.pageT), e = t * t * (3 - 2 * t);
    this.pageM.visible = t < 1; this.pageM.rotation.z = e * Math.PI;
    this.pageM.position.y = 7 + Math.sin(e * Math.PI) * 4;
    if (t >= 1) this.pageT = null;
  }
  // VII: warm pools of light on the table under the side lanterns
  updatePools(dt, time, want) {
    this.poolK = (this.poolK ?? 0) + (want - (this.poolK ?? 0)) * Math.min(1, dt * 2);
    if (!this.pools) {
      if (this.poolK < 0.01) return;
      this.pools = [[24, 250], [462, 250], [462, 700]].map(([x, y]) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.softDot(), color: 0xffa040, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        m.position.copy(V(x, y, 1.5)); m.scale.set(170, 1, 230); m.userData.noShadow = true; m.renderOrder = 3; this.tg.add(m); return m;
      });
    }
    this.pools.forEach((m, i) => { m.material.opacity = this.poolK * (0.5 + 0.08 * Math.sin(time * (9 + i)) + 0.06 * Math.sin(time * 3.1 + i)); m.visible = this.poolK > 0.01; });
  }
  // the moment a machine wakes (the page has just returned)
  wakeFx(i) {
    this.wake.pop[i] = 1;
    if (i === 0) { this.snort(true); this.wake.snortT = 6; this.flash(V(32, 560, 30), 0xffc860, 120, 0.6); }
    if (i === 1) { const p = this.furnaceGlow.position; this.fx.emit(p, { n: 40, color: 0xff7a20, speed: 120, up: 1, life: 1.2, gravity: -20, size: 6, drag: 0.6, alpha: 0.9 }); }
    if (i === 2) { const p = this.orrery.getWorldPosition(new THREE.Vector3()); this.fx.emit(this.tg.worldToLocal(p), { n: 40, color: 0xbfe6ff, speed: 90, up: 0.4, life: 1.4, gravity: 30, size: 4, drag: 0.6, alpha: 0.9 }); }
    if (i === 4) { for (const r of this.runeTabs) r.flash = 1; this.fx.emit(this.inkwellPos, { n: 30, color: 0x3a70ff, speed: 140, up: 1, life: 1.2, gravity: 60, size: 6, alpha: 0.9 }); }
    if (i === 5) { this.liquidU.splash.value = 1; this.fx.emit(V(92, 92, 40), { n: 40, color: 0xb070ff, speed: 110, up: 1, life: 1.4, gravity: 40, size: 6, drag: 0.5, alpha: 0.9 }); }
    if (i === 6) for (const p of this.lanternPos) this.fx.emit(p, { n: 20, color: 0xffb050, speed: 80, up: 0.8, life: 1, gravity: -20, size: 5, alpha: 0.9 });
    if (i === 7) { this.plasmaU.flash.value = 1; this.flash(V(L.REACTOR.x, L.REACTOR.y, 40), 0x66ccff, 160, 0.8); }
  }
  // Lights Out: when Cinder's flame moves, a jet of fire arcs from the snout to the shot it lights,
  // and small flames keep dancing there until the shot is made
  startJet(b, linger, big = 1, onArrive = null) { this.jet = { a: this.dragonSnout() ?? V(-123, 660, 237), b, t: 0, linger, big, onArrive }; }
  updateFlame(dt, g, time) {
    const m = g?.mission, lit = m?.need === 'flame' ? m.lit : null;
    if (lit !== this.flameLit) {
      this.flameLit = lit;
      const sp = lit && this.beaconSpots[lit];
      if (sp) this.startJet(V(sp[0], sp[1], sp[2] + 6), true); else if (this.jet?.linger) this.jet = null;
    }
    const j = this.jet; if (!j) return;
    if (j.t < 1) {
      j.t = Math.min(1, j.t + dt / 0.9);
      const P = new THREE.Vector3();
      const big = j.big ?? 1;
      for (let k = 0; k < 6; k++) {
        const s = Math.max(0, j.t - k * 0.035);
        P.lerpVectors(j.a, j.b, s); P.y += Math.sin(s * Math.PI) * 120;
        this.fx.emit(P, { n: big > 1 ? 3 : 2, color: k < 2 ? 0xffe080 : k % 2 ? 0xffa030 : 0xff5a10, speed: 40 * big, life: 0.7, gravity: -40, size: (20 - k * 2) * big, grow: 14 * big, drag: 1, alpha: 1 });
      }
      if (j.t >= 1) { this.flash(j.b, 0xff8a30, j.linger ? 90 : 220, 0.5); if (!j.linger) this.jet = null; j.onArrive?.(); }
    } else if (Math.random() < dt * 22) {
      const P = j.b.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30));
      this.fx.emit(P, { n: 1, color: Math.random() < 0.5 ? 0xff7a20 : 0xffc040, speed: 20, up: 1, life: 0.7, gravity: -70, size: 7, grow: -6, drag: 0.8, alpha: 0.85 });
    }
    void time;
  }

  // -------------------------------------------------------------- bumper zap
  // A coil kick is a magic zap (Noam): a rune circle flashes open and spins on the playfield
  // under the coil, a forked bolt strikes the ball, glitter drifts up and the ball glows violet.
  buildSigils() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    x.translate(128, 128); x.strokeStyle = '#fff'; x.shadowColor = '#fff'; x.shadowBlur = 10; x.lineCap = 'round';
    // a faint glowing disc behind the lines, so the circle reads even when small
    const disc = x.createRadialGradient(0, 0, 20, 0, 0, 124); disc.addColorStop(0, 'rgba(255,255,255,0.05)'); disc.addColorStop(0.85, 'rgba(255,255,255,0.22)'); disc.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = disc; x.fillRect(-128, -128, 256, 256);
    const circle = (r, w) => { x.lineWidth = w; x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.stroke(); };
    circle(116, 9); circle(96, 5); circle(50, 6);
    x.lineWidth = 5; x.beginPath();   // a six-pointed star between the rings
    for (let k = 0; k <= 6; k++) { const a = (k * 2 * Math.PI) / 3 - Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 100, Math.sin(a) * 100); }
    for (let k = 0; k <= 6; k++) { const a = (k * 2 * Math.PI) / 3 + Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 100, Math.sin(a) * 100); }
    x.stroke();
    // twelve rune marks drawn as strokes in the band between the outer rings
    for (let k = 0; k < 12; k++) {
      x.save(); x.rotate((k / 12) * Math.PI * 2); x.translate(0, -106); x.lineWidth = 3.5; x.beginPath();
      x.moveTo(0, -6); x.lineTo(0, 6);
      if (k % 3 === 0) { x.moveTo(0, -6); x.lineTo(4, -1); } else if (k % 3 === 1) { x.moveTo(-4, -4); x.lineTo(4, 2); } else { x.moveTo(0, 0); x.lineTo(-4, 5); }
      x.stroke(); x.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.sigils = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: 0xd4c0ff, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      m.visible = false; m.renderOrder = 6; this.tg.add(m);
      this.sigils.push({ m, t: 1, r: 20, spin: 1 });
    }
    // bright flashes (camera-facing glows) at the coil's crown and on the ball
    const fc = document.createElement('canvas'); fc.width = fc.height = 64;
    const fx2 = fc.getContext('2d'), fg = fx2.createRadialGradient(32, 32, 0, 32, 32, 32);
    fg.addColorStop(0, 'rgba(255,255,255,1)'); fg.addColorStop(0.25, 'rgba(255,255,255,0.55)'); fg.addColorStop(1, 'rgba(255,255,255,0)');
    fx2.fillStyle = fg; fx2.fillRect(0, 0, 64, 64);
    const flashT = new THREE.CanvasTexture(fc);
    this.flashes = [];
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashT, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.visible = false; sp.renderOrder = 6; this.tg.add(sp);
      this.flashes.push({ sp, t: 1, dur: 0.25, size: 60 });
    }
    // the big magic circle above the flippers answers every slingshot kick
    this.circlePulse = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: 0x5ff0e0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.circlePulse.position.set(T.MAGIC.x, 1.3, -T.MAGIC.y); this.circlePulse.scale.setScalar(T.MAGIC.d * 1.02); this.circlePulse.renderOrder = 5;
    this.tg.add(this.circlePulse);
    this.circleT = 1; this.zapT = 0;
  }
  flash(pos, color, size, dur = 0.25) {
    const f = this.flashes.find((q) => q.t >= 1) ?? this.flashes[0];
    f.t = 0; f.dur = dur; f.size = size; f.sp.position.copy(pos); f.sp.material.color.setHex(color); f.sp.visible = true;
  }
  // a slingshot kick: lightning crackles along its rubber, gold sparks fly with the ball and
  // the magic circle between the slings flares and turns
  slingZap(s, ballAt) {
    const sl = L.SLINGS.find((q) => q.id === s.id);
    const a = V(sl.a[0], sl.a[1], 16), b = V(sl.b[0], sl.b[1], 16);
    this.fx.arc(a, b, 0x9ffcff, 0.18, 10); this.fx.arc(a, b, 0xffe2a0, 0.12, 16);
    const dir = s.n.clone().normalize(); dir.y = 0.35;
    this.fx.emit(ballAt ?? s.mid, { n: 18, color: 0xffd890, speed: 320, dir, spread: 0.9, life: 0.5, gravity: -300, size: 4 });
    this.flash(s.mid, 0x9ffcff, 70, 0.22);
    this.fx.shockwave(V(T.MAGIC.x, T.MAGIC.y, 1.5), 0x5ff0e0, T.MAGIC.d * 0.55, 0.45);
    this.circleT = 0; this.circleSpin = (s.id === 'slingL' ? -1 : 1);
  }
  zap(at, ballAt, r, h0 = 0) {
    const sg = this.sigils.find((q) => q.t >= 1) ?? this.sigils[0];
    sg.t = 0; sg.r = r; sg.spin = Math.random() < 0.5 ? -1 : 1;
    sg.m.position.set(at.x, h0 + 1.2, at.z); sg.m.rotation.y = Math.random() * 6.28; sg.m.visible = true;
    sg.m.position.y = h0 + 74;   // floats over the coil's crown, where the camera can see it
    const top = at.clone(); top.y = h0 + 62;
    this.flash(top, 0xc8b0ff, 110, 0.28);
    if (ballAt) {
      // a forked bolt from the coil's crown to the ball
      for (const [c, amp] of [[0xf4ecff, 14], [0xa98bff, 24], [0xffffff, 8]]) this.fx.arc(top, ballAt, c, 0.2, amp);
      this.fx.emit(ballAt, { n: 10, color: 0xffffff, speed: 260, life: 0.25, size: 4, gravity: 0 });
      this.flash(ballAt, 0xe8dcff, 60, 0.2);
    }
    // magic glitter drifting up from the circle
    this.fx.emit(at.clone().setY(h0 + 20), { n: 14, color: 0xe6c8ff, speed: 70, up: 0.95, life: 1.0, gravity: 40, drag: 2.5, size: 4, jitter: r * 1.6 });
    this.zapT = 1;
  }
  updateSigils(dt) {
    for (const sg of this.sigils) {
      if (sg.t >= 1) { sg.m.visible = false; continue; }
      sg.t = Math.min(1, sg.t + dt / 0.55);
      const e = 1 - (1 - sg.t) ** 3;   // opens fast, then settles
      sg.m.scale.setScalar(sg.r * (2.4 + 3 * e));
      sg.m.rotation.y += dt * 4 * sg.spin * (1 - sg.t);
      sg.m.material.opacity = sg.t < 0.12 ? sg.t / 0.12 : (1 - sg.t) ** 1.5;
    }
    this.zapT = Math.max(0, this.zapT - dt * 5);
    for (const f of this.flashes) {
      if (f.t >= 1) { f.sp.visible = false; continue; }
      f.t = Math.min(1, f.t + dt / f.dur);
      f.sp.scale.setScalar(f.size * (0.6 + 0.6 * f.t));
      f.sp.material.opacity = (1 - f.t) ** 2;
    }
    this.circleT = Math.min(1, this.circleT + dt / 0.6);
    this.circlePulse.visible = this.circleT < 1;
    this.circlePulse.material.opacity = this.circleT < 0.1 ? this.circleT * 9 : (1 - this.circleT) ** 1.5 * 0.9;
    this.circlePulse.rotation.y += dt * 2.5 * (this.circleSpin ?? 1) * (1 - this.circleT);
  }

  // -------------------------------------------------------------- target beacons
  // Glowing circles around every shot the player should make next: a ring with a soft glow
  // inside and a wave rolling outward. They flare when a chapter (or a step) begins, then keep
  // pulsing until the shot is made. Self-lit and additive, so they read in the dark scenes.
  buildBeacons() {
    const avg = (pts) => pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
    this.beaconSpots = {
      orbitL: [28, 560, 0], orbitR: [462, 600, 0], ramp: [330, 600, 0], vault: [90, 650, 0], reactor: [228, 662, 0],
      crystals: [...avg(L.STANDUPS.map((t) => [t.x, t.y])), 0], drops: [...avg(L.DROPS.flatMap((d) => [d.a, d.b])), 0],
      lanes: [246, 886, 0], coils: [366, 765, 0], lift: [425, 555, 0],
      rune0: [-128, 744, L.DECK_H], rune1: [-76, 744, L.DECK_H], rune2: [-24, 744, L.DECK_H],
      ...Object.fromEntries(L.STANDUPS.map((t, i) => ['crystal' + i, [t.x, t.y, 0]])),
    };
    // the glow inside the ring: brightest at the rim, fading toward the middle
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const glowT = new THREE.CanvasTexture(c);
    const add = (o) => ({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, ...o });
    const ringG = new THREE.RingGeometry(17, 22, 48).rotateX(-Math.PI / 2);
    const waveG = new THREE.RingGeometry(20, 23, 48).rotateX(-Math.PI / 2);
    const glowG = new THREE.PlaneGeometry(52, 52).rotateX(-Math.PI / 2);
    this.beacons = [];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group(); g.visible = false;
      const glow = new THREE.Mesh(glowG, new THREE.MeshBasicMaterial(add({ map: glowT, opacity: 0.8 }))); glow.position.y = 1.4;
      const ring = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial(add({ opacity: 0.9 }))); ring.position.y = 1.5;
      const wave = new THREE.Mesh(waveG, new THREE.MeshBasicMaterial(add({ opacity: 0.6 }))); wave.position.y = 1.6;
      for (const m of [glow, ring, wave]) { m.castShadow = false; m.receiveShadow = false; m.renderOrder = 5; g.add(m); }
      this.tg.add(g);
      // Easier to read: a name label over the shot, with a shape that does not rely on colour
      const lc = document.createElement('canvas'); lc.width = 320; lc.height = 80;
      const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: lt, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      label.scale.set(176, 44, 1); label.position.y = 46; label.renderOrder = 20; label.visible = false; g.add(label);
      this.beacons.push({ g, glow, ring, wave, phase: i * 0.37, label, lc, lt });
    }
    this.easyRead = false;
    this.beaconKey = ''; this.beaconIntro = 0;
  }

  // which spots to light, from the game state: [spots, colour, strong]
  beaconTargets(g) {
    if (!g || this.t.tilted || g.over) return [[], 0, false];
    const m = g.mission;
    if (m) {
      const col = m.dark ? 0xff8a30 : m.finale ? 0xc8a0ff : 0x6fe3ff;
      const onDeck = this.t.balls.some((b) => b.mode === 'deck');
      // the trials that ask for one shot at a time light only that one
      if (m.need === 'flame') return [m.lit ? [m.lit] : [], col, true];
      if (m.need === 'heart') return [m.heart ? [m.heart] : [], col, true];
      if (m.need === 'crystal' && g.missingColours().length) return [g.missingColours().map((n) => 'crystal' + n), col, true];
      if (m.need === 'rune' && onDeck && g.nextRune() >= 0) return [['rune' + g.nextRune()], col, true];
      if (m.need === 'tour') return [[...this.tourWants(g)], col, true];
      if (m.need === 'shadow') return [m.shadow ? [m.shadow] : [], 0xb060ff, true];
      if (m.need === 'derby') return [[], col, false];
      const spots = {
        spin: ['orbitL'], ramp: ['ramp'], orbit: ['orbitL', 'orbitR'], lane: ['lanes'], crystal: ['crystals'],
        major: ['ramp', 'orbitL', 'orbitR', 'reactor', 'vault'], lock: ['reactor'], jackpot: ['reactor'], bumper: ['coils'], vault: ['vault'],
        reactor: ['reactor'], drop: ['drops'], charged: ['ramp', 'orbitL', 'orbitR', 'coils'],
        rune: onDeck ? [0, 1, 2].filter((i) => !g.runes[i]).map((i) => 'rune' + i) : ['lift'],
      }[m.need] ?? [];
      return [spots, col, true];
    }
    if (g.spellLit) return [['vault'], 0xffc050, true];
    // not lit yet: soft gold over the two ways to light the Vault
    return [['crystals', 'drops'], 0xffc050, false];
  }

  targetPoints(g) {
    return this.beaconTargets(g)[0].map((id) => this.beaconSpots[id]).filter(Boolean).map(([x, y, h]) => this.toWorld(x, y, h));
  }

  updateBeacons(dt, g, time) {
    const [spots, col, strong] = this.beaconTargets(g);
    const key = spots.join() + col + strong + (g?.mission ? g.mission.n + ':' + g.mission.stepI : '') + this.easyRead;
    if (key !== this.beaconKey) {
      // a new chapter, a new step or the Vault lighting up: the beacons flare
      if (strong && spots.length) this.beaconIntro = 1;
      this.beaconKey = key;
      this.beacons.forEach((b, i) => {
        const sp = this.beaconSpots[spots[i]];
        b.g.visible = !!sp;
        if (!sp) return;
        b.g.position.set(sp[0], sp[2], -sp[1]);
        for (const m of [b.glow, b.ring, b.wave]) m.material.color.setHex(col);
        b.label.visible = this.easyRead;
        if (this.easyRead) this.drawShotLabel(b, spots[i], g);
      });
    }
    this.beaconIntro = Math.max(0, this.beaconIntro - dt / 2.6);
    const k = this.beaconIntro, base = strong ? 1 : 0.8;
    for (const b of this.beacons) {
      if (!b.g.visible) continue;
      const pulse = 0.5 + 0.5 * Math.sin((time + b.phase) * 5);
      b.ring.material.opacity = (0.6 + 0.4 * pulse) * base + k * 0.4;
      b.ring.scale.setScalar(1 + k * 0.5);
      b.glow.material.opacity = (0.5 + 0.4 * pulse) * base + k * 0.5;
      b.glow.scale.setScalar(1 + k * 0.5);
      const w = ((time + b.phase) * (k > 0 ? 1.6 : 0.8)) % 1;   // a wave rolling outward
      b.wave.scale.setScalar(1 + w * (1.6 + k * 2));
      b.wave.material.opacity = (1 - w) * 0.7 * base;
    }
  }

  // Easier to read: the shot's name in white on a dark pill, after a shape that tells its kind
  // without colour: ◆ the Vault, ✖ the Still's shadow, ♥ the storm's heart, ★ Cinder's lit shot, ● any other
  drawShotLabel(b, id, g) {
    const NAMES = { orbitL: 'LEFT ORBIT', orbitR: 'RIGHT ORBIT', ramp: 'RAMP', vault: 'VAULT', reactor: 'REACTOR', crystals: 'CRYSTALS', drops: 'GEAR TARGETS', lanes: 'TOP LANES', coils: 'COILS', lift: 'LIFT', rune0: 'RUNE', rune1: 'RUNE', rune2: 'RUNE', crystal0: 'RUBY', crystal1: 'EMERALD', crystal2: 'SAPPHIRE' };
    const need = g?.mission?.need;
    const shape = id === 'vault' ? '\u25C6' : need === 'shadow' ? '\u2716' : need === 'heart' ? '\u2665' : need === 'flame' ? '\u2605' : '\u25CF';
    const text = shape + ' ' + (NAMES[id] ?? id.toUpperCase()), x = b.lc.getContext('2d');
    x.clearRect(0, 0, 320, 80);
    x.font = '900 38px Georgia, serif'; const w = Math.min(312, x.measureText(text).width + 34);
    x.fillStyle = 'rgba(0,0,0,0.88)'; x.strokeStyle = '#ffffff'; x.lineWidth = 3;
    x.beginPath(); x.roundRect(160 - w / 2, 8, w, 64, 32); x.fill(); x.stroke();
    x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 160, 42, 296);
    b.lt.needsUpdate = true;
  }

  // -------------------------------------------------------------- inserts (lamps)
  buildInserts() {
    const tg = this.tg;
    this.inserts = {};
    const mk = (id, geo, x, y, col, rot = 0) => {
      const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(col).multiplyScalar(0.25), emissive: col, emissiveIntensity: 0, roughness: 0.25, transparent: true, opacity: 0.95 });
      const g = geo.clone(); g.rotateZ(rot); g.rotateX(-Math.PI / 2);
      const o = new THREE.Mesh(g, m); o.position.copy(V(x, y, 0.35)); o.userData.noShadow = true; o.receiveShadow = true;
      tg.add(o); this.inserts[id] = { m, on: 0, blink: false };
    };
    const circle = new THREE.CircleGeometry(7, 24);
    const arrowS = new THREE.Shape(); arrowS.moveTo(0, 14); arrowS.lineTo(9, -4); arrowS.lineTo(3, -2); arrowS.lineTo(3, -12); arrowS.lineTo(-3, -12); arrowS.lineTo(-3, -2); arrowS.lineTo(-9, -4); arrowS.closePath();
    const arrow = new THREE.ShapeGeometry(arrowS);
    const diamondS = new THREE.Shape(); diamondS.moveTo(0, 9); diamondS.lineTo(6, 0); diamondS.lineTo(0, -9); diamondS.lineTo(-6, 0); diamondS.closePath();
    const diamond = new THREE.ShapeGeometry(diamondS);
    L.LANES.forEach((l, i) => mk('lane' + i, circle, l.x, 838, 0xffd060));
    [0, 1, 2].forEach((i) => mk('crystal' + i, diamond, 168 + i * 16, 640 + i * 10, 0xc080ff));
    [0, 1].forEach((i) => mk('lock' + i, circle, 228, 621 - i * 18, 0x50c0ff));   // two locks: Overload
    mk('vault', arrow, 96, 560, 0xffa040, 0.2);
    mk('ramp', arrow, 330, 560, 0xff6040, -0.08);
    mk('orbitL', arrow, 24, 500, 0x60ff90, 0.05);
    mk('lift', arrow, 400, 492, 0x55aaff, 0.75);
    mk('kickback', arrow, 24, 170, 0xff4040, 0);
    mk('save', new THREE.CircleGeometry(9, 24), 244, 72, 0xff3030);
    // spell gems sit in the magic circle's medallions (left, top, right: 0.425 d from its centre);
    // the bonus multipliers are jewels set into its gear ring, along the lower arc
    const mr = T.MAGIC.d * 0.425;
    [[-mr, 0], [0, mr], [mr, 0]].forEach(([dx, dy], i) => mk('m_' + ['fire', 'frost', 'storm'][i], new THREE.CircleGeometry(8.5, 6), T.MAGIC.x + dx, T.MAGIC.y + dy, [0xff5020, 0x60c8ff, 0xb070ff][i]));
    [2, 3, 4, 5, 6].forEach((x, i) => { const a = (222 + i * 24) * Math.PI / 180, rr = T.MAGIC.d * 0.3; mk('x' + x, new THREE.CircleGeometry(5, 16), T.MAGIC.x + Math.cos(a) * rr, T.MAGIC.y + Math.sin(a) * rr, 0xffd060); });
  }

  // -------------------------------------------------------------- ball
  // Swap the procedural stand-ins for the photo-real hero models once they are decoded.
  loadModels() {
    const M = this.M;
    const hide = (list) => list.forEach((o) => (o.visible = false));
    // the start card shows how many models arrived, so a failure is visible without a console
    const tally = (this.modelTally = { ok: 0, bad: 0, why: '' }), note = () => {
      const el = typeof document !== 'undefined' && document.getElementById('models');
      if (el) el.textContent = ` · models ${tally.ok}/${N}` + (tally.bad ? ` (${tally.bad} failed: ${tally.why})` : '');
    };
    const N = 11;
    const use = (name, env, place) => loadModel(name, env).then((fit) => { place(fit); tally.ok++; note(); })
      .catch((e) => { tally.bad++; tally.why ||= String(e?.message ?? e).slice(0, 90); note(); console.warn('model', name, 'not loaded:', e); });
    use('coil', 1.2, (fit) => {
      for (const b of this.bumpers) {
        const m = fit({ width: 2 * (b.r + 11) });
        const H = m.userData.size.y;
        hide(b.g.children.filter((o) => o !== b.core));
        b.core.position.y = H - 10; b.core.scale.setScalar(0.8); b.model = true;   // the plasma spark inside the crown
        b.g.add(m);
      }
    });
    use('reactor', 1.2, (fit) => {
      const r = L.REACTOR, m = fit({ width: 2 * (r.r + 8) });
      hide([...this.reactorProc, this.cage]);
      this.reactor.add(m); this.liveGlow('core', m, 0x80d8ff);
      const H = m.userData.size.y, y = H * 0.34 + (r.r - 3) * 0.72;   // the orb rests in the claws
      this.reactorOrb.position.y = y; this.reactorCore.position.y = y;
      this.orreryBase = y + (r.r - 3) + 12;   // floats just above the orb
      if (this.orreryModel) this.orreryModel.position.y = this.orreryBase;
    });
    use('orrery', 1.2, (fit) => {
      const m = fit({ width: 84 });
      hide(this.orrery.children);
      this.orrery.position.y = 0; m.position.y = this.orreryBase ?? 98;   // set again once the cradle is placed
      this.orrery.add(m); this.orreryModel = m; this.liveGlow('orr', m, 0xffd890);
    });
    use('grimoire', 1, (fit) => {
      const m = fit({ width: 74 }); m.position.y = -2;
      hide([this.bookL, this.bookR]); this.book.add(m); this.bookModel = m; this.liveGlow('book', m, 0x8ab0ff);
    });
    use('boiler', 1.2, (fit) => {
      const m = fit({ height: 104 });
      hide(this.boiler.children); this.boiler.add(m);
      this.boilerTop.copy(V(396, 92, 110));
    });
    // Stage 6 props: image-to-3D (Rodin Gen-2.5 Fast) from pictures, shrunk like the hero models.
    // Measured on the models: the vat's liquid is at 0.528 of its -0.863..0.864 height, 0.63 wide;
    // the clock's dial centre is at y 0.225 (bottom -0.8405), its rim 0.46, face 0.41, front z 0.2135.
    // A patch of a model's own texture glows: the grey frosted lantern glass (blue at half its red or more; brass has almost none), the blue and violet potions.
    const glow = (m, key, colour, mask, uniform) => m.traverse((o) => {
      if (!o.isMesh || o.material.userData[key]) return;
      const mat = o.material; mat.userData[key] = true;
      mat.customProgramCacheKey = () => 'glow-' + key;   // the patch text is the same for every key: keep their programs apart
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uGlowK = uniform;
        sh.fragmentShader = 'uniform float uGlowK;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { vec3 tc = diffuseColor.rgb; float lum = dot(tc, vec3(0.299, 0.587, 0.114));
            float sat = max(tc.r, max(tc.g, tc.b)) - min(tc.r, min(tc.g, tc.b));
            totalEmissiveRadiance += ${colour} * (${mask}) * uGlowK; }`);
      };
    });
    use('vat', 1.2, (fit) => {
      const m = fit({ height: 64 }), s = m.children[0].scale.x, [tub, r1, r2, liquid] = this.vat.children;
      hide([tub, r1, r2]); this.vat.add(m); this.liveGlow('vat', m, 0xffffff);
      liquid.position.y = this.vatLevel = (0.528 + 0.863) * s + 0.4;   // the recipe colour rides on the model's own potion
      liquid.scale.setScalar((0.63 * s) / 33); this.vatR = 0.5 * s;
    });
    use('lantern', 1.2, (fit) => {
      this.lanternGroups.forEach((g, i) => {
        hide(g.children.slice(2));   // the foot and post stay, the head is the model
        const m = fit({ height: 40 }); m.position.y = 42;
        m.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.userData.noShadow = true; } });   // (its own glow)
        glow(m, 'lantern', 'vec3(1.0, 0.62, 0.25)', 'smoothstep(0.35, 0.5, tc.b / max(tc.r, 0.01)) * smoothstep(0.08, 0.16, lum)', this.lanternGlows[i]);
        g.add(m);
      });
    });
    use('clock', 1, (fit) => {
      const m = fit({ height: 186 }), s = m.children[0].scale.x, c = this.clock;
      m.position.set(c.position.x, c.position.y - (0.225 + 0.8405) * s, -995 + 0.2568 * s);
      c.parent.add(m);
      c.children[1].visible = false;                           // the model has its own brass rim
      c.scale.setScalar((0.41 * s) / 62); c.position.z = m.position.z + 0.2135 * s + 0.4;   // face and moving hands on its dial
    });
    use('bottles', 1.2, (fit) => {
      hide(this.bottles);
      [0.35, -0.3, 0.2, -0.4, 0.3].forEach((r, k) => {
        const m = fit({ width: 48 }); m.position.set(24 + k * 120, 124, -980); m.rotation.y = r;
        glow(m, 'potion', 'diffuseColor.rgb * 2.5', 'smoothstep(0.08, 0.25, tc.b - min(tc.r, tc.g))', this.bottleGlow);
        this.backbox.add(m);
      });
    });
    use('inkwell', 1.1, (fit) => {
      const m = fit({ height: 46 }); m.position.copy(this.inkModelAt); m.rotation.y = Math.PI / 2;   // the quill leans out over the table
      this.inkQuill.visible = false; this.annex.add(m);
    });
    use('dragon', 1.1, (fit) => {
      // a giant lurking behind the Enchanter's Annex, chest and head rising over it, watching the
      // table (the model's head points along its -x). Its statue plinth is clipped away.
      const m = fit({ length: 714 });
      m.position.set(-260, -180, -1000); m.rotation.y = 2.2;
      this.backbox.add(m); this.dragon = m; this.dragonBase = -180;
      m.updateMatrixWorld(true);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(this.tg.matrixWorld);
      const cut = new THREE.Plane().setFromNormalAndCoplanarPoint(up, m.localToWorld(new THREE.Vector3(0, m.userData.size.y * 0.2 / m.scale.y, 0)));
      // the plinth's triangles are dropped once here (no per-pixel clipping); the dragon casts no
      // shadow and stays out of the ball's mirror (layer 2: main camera only), it is drawn once a frame
      const w = new THREE.Vector3();
      m.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false; o.layers.set(2);
        const g = o.geometry, pos = g.attributes.position, n = g.index ? g.index.count : pos.count;
        const at = (k) => (g.index ? g.index.getX(k) : k);
        const below = new Uint8Array(pos.count);
        for (let i = 0; i < pos.count; i++) below[i] = cut.distanceToPoint(w.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)) < 0 ? 1 : 0;
        const keep = [];
        for (let k = 0; k < n; k += 3) { const a = at(k), b = at(k + 1), c = at(k + 2); if (!(below[a] && below[b] && below[c])) keep.push(a, b, c); }
        g.setIndex(keep);
      });
      // wide screens keep its head and shoulders in frame
      this.dragonFit = [[-120, 800, 220], [-420, 900, 300]];
      this.rigDragon(m);
      // a phone sees only the playfield, so there he comes closer and bigger: head, horns and
      // neck rising over the Annex on the left, snout at (100, 700) and 380 mm up, watching the table
      this.dragonPoses = { wide: { p: m.position.clone(), r: m.rotation.y, s: m.scale.x } };
      const r0 = m.rotation.y, s0 = m.scale.x, p0 = m.position.clone();
      m.rotation.y = 2.4; m.scale.setScalar(s0 * 1.25); m.position.set(0, 0, 0); m.updateMatrixWorld(true);
      const q = this.dragonSnout(), want = V(100, 700, 380);
      this.dragonPoses.phone = { p: want.sub(q), r: 2.4, s: s0 * 1.25 };
      m.rotation.y = r0; m.scale.setScalar(s0); m.position.copy(p0);
      this.setDragonPose(this.dragonPortrait);
      this.onDragon?.();
    });
  }

  buildBall() {
    this.cubeRT = new THREE.WebGLCubeRenderTarget(128, { generateMipmaps: false, minFilter: THREE.LinearFilter, type: THREE.HalfFloatType });
    this.cubeCam = new THREE.CubeCamera(4, 4000, this.cubeRT);
    this.scene.add(this.cubeCam);
    this.cubeFace = 0;
    // Phong + raw cube map: a true mirror (no PMREM re-filter each frame) with light highlights.
    // A silver steel ball: a bright metal body under the lamps, mixed with the live mirror image.
    this.ballMat = new THREE.MeshPhongMaterial({ color: 0xc4c8d0, specular: 0xb8b8b8, shininess: 400, envMap: this.cubeRT.texture, combine: THREE.MixOperation, reflectivity: 0.93 });
    // What a real ball mirrors: the cabinet's lamps overhead. Bright HDR discs at the two lamp
    // positions, on layer 1, which only the ball's cube camera sees.
    this.cubeCam.children.forEach((c) => c.layers.enable(1));
    this.lampDiscs = [];
    for (const l of [this.lampLow, this.lampHigh]) {
      const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide });
      const d = new THREE.Mesh(new THREE.CircleGeometry(420, 40), m);
      this.tg.updateMatrixWorld(true);
      d.position.copy(l.position); d.lookAt(this.tg.localToWorld(l.target.position.clone()));
      d.layers.set(1); this.tg.add(d); this.lampDiscs.push(d);
    }
    this.ballGeo = new THREE.SphereGeometry(R, 40, 28);
    this.ballMeshes = [];
    // enchanted-ball rune sprites (after a containment lock)
    this.runeSprites = [];
    const smat = new THREE.SpriteMaterial({ map: T.softDot(), color: 0x66ccff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    for (let i = 0; i < 4; i++) { const s = new THREE.Sprite(smat); s.scale.setScalar(9); s.visible = false; this.tg.add(s); this.runeSprites.push(s); }
  }
  ballMesh(i) {
    while (this.ballMeshes.length <= i) {
      const m = new THREE.Mesh(this.ballGeo, this.ballMat); m.castShadow = true; m.visible = false; this.tg.add(m); this.ballMeshes.push(m);
    }
    return this.ballMeshes[i];
  }
  ballPos(b, out = new THREE.Vector3()) {
    let h = b.h ?? 0;
    if (b.mode === 'deck' || (b.mode === 'held' && b.heldWorld === 'deck')) h = L.DECK_H;
    if (b.mode === 'held') h -= 7;
    if (b.mode === 'shooter' || b.mode === 'play') h = 0;
    return out.set(b.x, h + R, -b.y);
  }

  // -------------------------------------------------------------- per-frame
  update(dt, g) {
    const t = this.t, time = (this.time += dt);
    // flippers
    for (const e of this.flippers.values()) {
      const f = e.f;
      e.piv.rotation.y = f.ang;
      const k = Math.abs(f.ang - f.rest) / Math.abs(f.up - f.rest);
      for (const gr of e.gears) gr.rotation.y = -f.ang * 3;
      for (const fg of e.fingers) fg.rotation.y = -k * 0.9 * (f.dir > 0 ? 1 : -1);
      if (e.piston) e.piston.position.x = -k * 6;
      if (e.rune) e.rune.emissiveIntensity = 1.0 + k * 2.4;
      if (e.nibM) e.nibM.emissiveIntensity = 0.7 + k * 2.2;
      if (e.nibM && this.wake.k[4] > 0.5 && k > (e.k0 ?? 0) + 0.05) {   // V: the quills write as they swing
        const tip = e.piv.localToWorld(new THREE.Vector3(f.len + 4, 13, 0));
        this.fx.emit(this.tg.worldToLocal(tip), { n: 2, color: 0x2a5cff, speed: 25, life: 0.9, gravity: 40, size: 4, drag: 1.5, alpha: 0.85 });
      }
      e.k0 = k;
    }
    // balls
    const live = t.balls.filter((b) => b.mode !== 'gone');
    for (let i = 0; i < this.ballMeshes.length; i++) this.ballMeshes[i].visible = false;
    live.forEach((b, i) => {
      const m = this.ballMesh(i);
      this.ballPos(b, m.position);
      m.visible = !(b.mode === 'pipe' && b.animT < 0.82) && !(this.endT != null && b.mode === 'held');
      if (i === 0) this.ballLight.position.copy(m.position);   // at the centre: its glossy reflection hides under the ball
    });
    // dark scenes: everything sinks into shadow except the ball (own light + a faint glow) and
    // the flippers (their rune light is never dimmed)
    const dark = THREE.MathUtils.clamp((0.7 - this.gi) / 0.5, 0, 1);
    // (a coil zap makes the ball flare violet for a moment)
    this.ballLight.intensity = live.length ? dark * 70 + this.zapT * 260 : 0;
    this.ballLight.color.setRGB(0.81 + 0.1 * this.zapT, 0.89 - 0.35 * this.zapT, 1);
    this.ballMat.emissive.setRGB(0.3 * dark, 0.42 * dark, 0.68 * dark);   // a moonlit ball you can always follow
    this.ballMat.reflectivity = 0.93 - 0.45 * dark;                          // (the chrome mirror would hide the glow)
    // the mirrored lamp discs: warm white, out with the lamps in the dark scenes
    for (const d of this.lampDiscs) d.material.color.setRGB(3.5, 3.4, 3.2).multiplyScalar(this.gi);
    // enchanted runes orbit the first enchanted ball
    const eb = live.find((b) => b.enchantT > 0);
    this.runeSprites.forEach((s, i) => {
      s.visible = !!eb;
      if (!eb) return;
      eb.enchantT -= i === 0 ? dt : 0;
      const p = this.ballPos(eb, new THREE.Vector3()), a = time * 5 + (i * Math.PI) / 2;
      s.position.set(p.x + Math.cos(a) * 22, p.y + 6 + Math.sin(time * 7 + i) * 6, p.z + Math.sin(a) * 22);
      s.material.opacity = Math.min(1, eb.enchantT);
    });
    // plunger
    this.plunger.position.z = -(L.SHOOTER.y - R - 6) + t.plunger * 30;
    this.spring.scale.z = 1 - t.plunger * 0.35;
    // drops
    t.main.drops.forEach((d, i) => {
      const want = d.up ? 0 : -24, o = this.drops[i];
      o.h += (want - o.h) * Math.min(1, dt * (d.up ? 10 : 30));
      o.face.position.y = o.h;
    });
    // bumpers
    for (const b of this.bumpers) {
      b.flash = Math.max(0, b.flash - dt * 4);
      b.domeM.emissiveIntensity = 0.5 + b.flash * 4;
      b.coreM.emissiveIntensity = (b.model ? 0.6 : 1.5) + b.flash * 6;
      b.emb.emissiveIntensity = 1 + b.flash * 3;
      const snap = b.flash > 0.6 ? (1 - b.flash) / 0.4 : b.flash / 0.6;
      b.ring.position.y = 14 - (b.flash > 0 ? 12 * Math.sin(Math.min(1, (1 - b.flash) * 2.2) * Math.PI) : 0);
      b.jolt.multiplyScalar(Math.exp(-dt * 10));
      b.g.position.x = b.g.userData.x0 ?? (b.g.userData.x0 = b.g.position.x);
      b.g.position.x = b.g.userData.x0 + b.jolt.x * Math.cos(time * 60);
      b.g.position.z = (b.g.userData.z0 ?? (b.g.userData.z0 = b.g.position.z)) + b.jolt.y * Math.cos(time * 60);
      void snap;
    }
    // slings
    for (const s of this.slings) {
      s.flash = Math.max(0, s.flash - dt * 6);
      s.band.position.copy(s.base).addScaledVector(s.n, s.flash * 7);
      s.plateM.emissiveIntensity = 0.9 + s.flash * 5;
    }
    // crystals, runes
    const mi = g?.mission, recipe = mi?.recipe, order = mi?.order && mi.need === 'rune' ? mi.order : null;
    const blink = Math.sin(time * 10) > 0 ? 1 : 0;
    this.crystals.forEach((c, i) => {
      c.flash = Math.max(0, c.flash - dt * 3);
      if (recipe) {   // Potion of Seeing: each crystal is one of the three colours; the missing ones blink
        const hex = POTION_COLOURS[i].hex, done = mi.need !== 'crystal' || recipe.includes(i), next = !done;
        c.m.color.setHex(hex); c.m.emissive.setHex(hex);
        c.m.emissiveIntensity = (done ? 2.2 : next ? 0.6 + 2.6 * blink : 0.5) + c.flash * 4;
        return;
      }
      if (c.m.emissive.getHex() !== 0x8a40ff) { c.m.color.setHex(0xc69bff); c.m.emissive.setHex(0x8a40ff); }
      c.m.emissiveIntensity = (g?.crystals[i] ? 2.2 : 0.35) + c.flash * 4 + (g?.crystals[i] ? Math.sin(time * 4) * 0.4 : 0);
    });
    const runeBase = 0.15 + this.wake.k[4] * 1.0;
    const smudge = mi?.id === 'ink' && mi.stepI === 2;   // Ink Trial, act 3: the Still smudges the new runes
    this.runeTabs.forEach((r, i) => {
      r.flash = Math.max(0, r.flash - dt * 3);
      if (smudge) { r.m.emissiveIntensity = 0.4 + 1.6 * Math.max(0, Math.sin(time * (2.3 + i * 0.7) + i * 2) * Math.sin(time * 7.1 + i)) + r.flash * 4; return; }
      if (order) {   // the Ink Trial: runes made stay lit, the one to hit next blinks
        const done = order.indexOf(i) < mi.got, next = g.nextRune() === i;
        r.m.emissiveIntensity = (done ? 2.5 : next ? 0.3 + 3 * blink : runeBase) + r.flash * 4;
        return;
      }
      r.m.emissiveIntensity = (g?.runes[i] ? 2.5 : runeBase) + r.flash * 4;
    });
    this.deckBumper.flash = Math.max(0, this.deckBumper.flash - dt * 4);
    this.deckCrystalM.emissiveIntensity = 0.8 + this.deckBumper.flash * 5 + Math.sin(time * 9) * 0.15;
    // reactor
    const charge = Math.max(g ? g.charge : 0.2, this.wake.k[7] * 0.9);
    this.plasmaU.t.value = time; this.plasmaU.charge.value = charge;
    this.plasmaU.flash.value = Math.max(0, this.plasmaU.flash.value - dt * 2.5);
    this.cage.rotation.y += dt * (0.3 + charge * 2);
    this.reactorLight.intensity = (1.3 + charge * 2.5 + this.plasmaU.flash.value * 6) * 108 * this.gi;
    const bx = g ? g.bonusX : 1;
    this.updateWake(dt, time, g);
    this.updateCinder(dt, g, time);
    this.updateHeart(dt, g, time);
    this.updateComets(dt);
    this.updateTimers(dt);
    this.updateBolt(dt);
    this.updateBlots(dt);
    this.updateOrb(dt, time);
    this.updatePillar(dt);
    this.updateFog(dt, time, g);
    this.updateReactorArcs(dt, g);
    this.updateShadow(dt, g, time);
    this.updateEnding(dt, time);
    const orr = this.wake.orr;   // (the orrery stands frozen until chapter III wakes it)
    for (const p of this.planets) p.piv.rotation.y += dt * p.speed * (0.5 + bx * 0.5) * orr;
    if (this.orreryModel) this.orreryModel.rotation.y += dt * 0.35 * (0.5 + bx * 0.5) * orr;
    // grimoire: hovers and flaps; slams shut on mission start
    this.bookSlam = Math.max(0, this.bookSlam - dt);
    const open = this.endT != null ? 1.35 : this.bookSlam > 0 ? 0 : 0.55 + Math.sin(time * 2.2) * 0.18;
    this.bookOpen += (open - this.bookOpen) * Math.min(1, dt * (this.bookSlam > 0 ? 25 : 3));
    this.bookL.rotation.z = this.bookOpen; this.bookR.rotation.z = -this.bookOpen;
    this.book.position.y = 80 + Math.sin(time * 1.3) * 6 - (this.bookSlam > 0 ? 40 * Math.min(1, this.bookSlam) : 0);
    this.book.rotation.y = 0.3 + Math.sin(time * 0.7) * 0.2;
    // spinner
    this.spinVel *= Math.exp(-dt * 1.4);
    this.spinAng += this.spinVel * dt;
    this.spinner.rotation.x = this.spinAng;
    // lift chain + lift plate glow
    if (t.balls.some((b) => b.mode === 'lift')) this.liftPhase += dt * 0.45;
    const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 36; i++) {
      const s = (((i / 36 + this.liftPhase) % 1) + 1) % 1, P = this.liftPath, p = P.at(s * P.len), tn = P.tangent(s * P.len);
      q.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(tn[0], tn[2], -tn[1]).normalize());
      M4.compose(V(p[0], p[1], p[2] + 3), q, new THREE.Vector3(1, 1, 1));
      this.links.setMatrixAt(i, M4);
    }
    this.links.instanceMatrix.needsUpdate = true; void up;
    this.liftGlowM.opacity = t.liftLit ? 0.35 + Math.sin(time * 5) * 0.25 : 0.04;
    // saucers glow
    // Containment: dark while shut, a slow pulse when open, a fast one in multiball
    const lockOpen = g && (g.lockLit || g.mission?.need === 'lock');
    this.saucers.lock.glowM.opacity = (g?.multiball ? 0.6 + Math.sin(time * 10) * 0.4 : lockOpen ? 0.65 + Math.sin(time * 4) * 0.3 : 0.06) * this.gi;
    this.saucers.vault.glowM.opacity = (g?.spellLit ? 0.5 + Math.sin(time * 8) * 0.4 : 0.15) * this.gi;
    // potion vat
    this.liquidU.t.value = time; this.liquidU.splash.value = Math.max(0, this.liquidU.splash.value - dt * 1.5);
    // the vat shows the colour the Potion needs next (gold when it is ready to pour); brewed, it stays violet
    const vt = this.vatTarget;
    const missC = recipe ? g.missingColours() : [];   // the vat cycles through the colours it still needs, gold once ready to pour
    if (recipe) vt.setHex(missC.length ? POTION_COLOURS[missC[Math.floor(time / 1.2) % missC.length]].hex : 0xffc040);
    else if (this.pages[5]) vt.setHex(0x9a5cff); else vt.setRGB(0.27, 0.92, 0.33);
    this.vatCol.lerp(vt, Math.min(1, dt * 3)); this.liquidU.col.value.copy(this.vatCol);
    const potion = this.act(g, 'potion');
    const boil = potion ? 0.15 + 0.35 * potion(0) + 0.5 * potion(1) : this.wake.k[5];
    if (Math.random() < dt * (6 + 12 * boil)) this.fx.emit(V(92 + (Math.random() - 0.5) * 2 * (this.vatR ?? 22), 92 + (Math.random() - 0.5) * 2 * (this.vatR ?? 20), this.vatLevel ?? 32), { n: 1, color: this.vatCol.getHex(), speed: 20 + 20 * boil, up: 1, life: 1.4, gravity: 30, size: 4 + 2 * boil, drag: 0.5, alpha: 0.7 });
    this.updateFlame(dt, g, time);
    if (Math.random() < dt * 2) this.fx.emit(this.boilerTop, { n: 1, color: 0x6a645c, speed: 20, up: 1, life: 1.4, gravity: 10, size: 8, grow: 10, drag: 0.8, alpha: 0.12 });
    for (const f of this.flames) f.scale.set(1, 1 + Math.sin(time * 17 + f.position.x) * 0.15, 1);
    // gas lamps: steady with a faint breath; they go out in the dark scenes
    const lampK = (1 + Math.sin(time * 9.3) * 0.012 + Math.sin(time * 5.7) * 0.01) * this.gi;
    this.lampLow.intensity = 2600 * lampK; this.lampHigh.intensity = 2900 * lampK;
    this.coilFlash = Math.max(0, (this.coilFlash ?? 0) - dt * 6);
    this.nestLight.intensity = (120 + this.coilFlash * 520) * Math.max(this.gi, this.coilFlash * 0.5); this.annexLight.intensity = 170 * Math.max(this.gi, 0.9 * (this.speakK ?? 0)) * (1 + 2.6 * (this.speakK ?? 0) * (0.9 + 0.1 * Math.sin(time * 13)));   // (lit up like firelight while Cinder speaks)
    this.lanternMats.forEach((m, i) => {
      const lk = this.lanternKs[i];
      m.emissiveIntensity = 2.2 * Math.max(0.04, lampK) * lk;
      this.lanternGlows[i].value = 1.4 * Math.max(0.04, lampK) * lk;
      this.lanternFlames[i].color.setRGB(1, 0.94, 0.75).multiplyScalar(Math.max(0.08, this.gi) * Math.min(1, lk));
    });
    // backbox animation
    // the great clock is Isadora's Stopclock: stopped at four o'clock until a page comes back, then
    // each page moves it on one hour (the minute hand sweeps round once) toward twelve at the finale
    const nPages = this.pages.filter(Boolean).length, hr = 4 + nPages;
    this.clockH = this.clockH == null || Math.abs(hr - this.clockH) > 1.01 ? hr : this.clockH + Math.sign(hr - this.clockH) * Math.min(Math.abs(hr - this.clockH), dt * 0.45);   // (a story loaded: it shows its hour at once)
    this.clockRun = (this.clockRun ?? 0) + (nPages ? dt / 240 : 0);   // a slow tick once the workshop's time runs again
    const co = this.clockOff ?? 0;
    this.minHand.rotation.z = -(((this.clockH % 1) + this.clockRun) % 1) * Math.PI * 2 - co; this.hourHand.rotation.z = -(this.clockH / 12) * Math.PI * 2 - co / 12;
    // chapter I: each lane found turns the gear wall one notch, like a key winding a spring
    const kick = Math.min(this.gearKick ?? 0, dt * 2.2); this.gearKick = (this.gearKick ?? 0) - kick;
    for (const w of this.wallGears) w.gm.rotation.z += dt * w.sp * (0.6 + charge * 2) + Math.sign(w.sp) * kick * (Math.PI * 2 / w.t) * 2;
    this.pageTags.forEach((p, i) => {
      p.pop = Math.max(0, p.pop - dt * 0.5);
      const found = !!this.pages[i], cur = i === this.pageCur;
      p.m.color.setHex(found ? 0xffffff : 0x3a3028);
      p.m.emissiveIntensity = (found ? 0.55 : cur ? 0.18 + 0.16 * Math.sin(time * 4) : 0) + p.pop * 2.5;
      p.tag.scale.setScalar(1 + p.pop * 0.6);
    });
    this.bigGear.rotation.z += dt * 0.25 * (t.deckTime > 0 ? 4 : 1);
    this.smallGear.rotation.z -= dt * 0.25 * (78 / 36) * (t.deckTime > 0 ? 4 : 1);
    // kickback piston
    this.kickback.position.x = 0 + (this.kickT ?? 0) * 14; this.kickT = Math.max(0, (this.kickT ?? 0) - dt * 4);
    // inserts
    this.updateInserts(g, time);
    this.updateBeacons(dt, g, time);
    this.updateSigils(dt);
    // global light state
    this.blackout = Math.max(0, this.blackout - dt);
        this.pfMat.emissiveIntensity = (0.7 + Math.sin(time * 1.7) * 0.12 + charge * 0.4) * this.gi;
    // lightning in the storm window lights the room (brightness curve of the video)
    let storm = 0;
    const sv = this.storm?.video;
    if (sv && !sv.paused && sv.readyState >= 2) storm = this.storm.light[Math.min(this.storm.light.length - 1, Math.floor(sv.currentTime * this.storm.fps))] ?? 0;
    const gi = this.giTarget();
    this.boltK = Math.max(0, (this.boltK ?? 0) - dt * 3.5);   // a lane's lightning lights the room for a moment
    const bolt = this.boltK * (Math.random() < 0.3 ? 0.4 : 1);
    this.hemi.intensity = 0.6 * gi + 0.9 * storm * gi + 2.2 * bolt;
    this.key.intensity = 1.3 * gi + 1.5 * bolt;
    // the room's reflection light follows the scene too, so dark scenes really go dark
    if (this.envBase) this.scene.environmentIntensity = this.envBase * Math.max(0.06, gi);
    this.hemi.color.setRGB(0.6 + 0.2 * storm, 0.64 + 0.2 * storm, 0.85 + 0.15 * storm);
    // the back wall sits in near darkness until the lightning catches it
    const pc = (0.68 + 0.4 * storm) * Math.max(0.25, gi);
    this.panelM.color.setScalar(pc); this.stormM.color.setScalar(pc);
    this.fx.update(dt);
  }

  get gi() { return this._gi ?? 1; }
  giTarget() {
    let target = this.blackout > 0 ? 0.02 : this.dim;
    if (this.shadowK > 0.5) target *= 1 - 0.55 * Math.min(1, (this.shadowAge ?? 0) / 12);   // (Lights Out: the Still's shadow drinks the light)
    if ((this.smudgeT ?? 0) > 0 && Math.random() < 0.06) target *= 0.3;   // (the Ink Trial's last act: the lights stutter)
    this._gi = (this._gi ?? 1) + (target - (this._gi ?? 1)) * 0.12;
    return Math.min(1, this._gi + (this.boltK ?? 0) * 0.45);   // (a lane's lightning lights the room for a moment)
  }

  // Which shots the rune ink leads to (order = T.SHOT_TARGETS): lit shots pulse
  // strongly, the rest shimmer faintly so the ink always feels alive.
  updateFlow(g, time) {
    if (!this.flowU) return;
    this.flowU.uFlowT.value = time;
    const idle = 0.12, on = (c) => (c ? 1 : idle);
    const tilted = this.t.tilted, k = tilted ? 0 : this.gi;
    const need = g?.mission?.need, major = need === 'major', tw = this.tourWants(g);
    const orbit = need === 'orbit' || need === 'charged' || major || tw.has('orbitL') || tw.has('orbitR');
    const lit = [orbit || need === 'spin', g?.spellLit || need === 'vault' || major, g?.lockLit || g?.multiball || need === 'lock' || need === 'jackpot' || need === 'reactor' || major || tw.has('reactor'), need === 'ramp' || need === 'charged' || major || tw.has('ramp'), this.t.liftLit || need === 'rune', orbit];
    this.flowU.uLitA.value.set(on(lit[0]) * k, on(lit[1]) * k, on(lit[2]) * k);
    this.flowU.uLitB.value.set(on(lit[3]) * k, on(lit[4]) * k, on(lit[5]) * k);
  }

  // the shots a tour step still asks for
  tourWants(g) {
    const m = g?.mission;
    if (m?.need !== 'tour') return new Set();
    const left = m.shots.filter((s) => !m.done.includes(s));
    return new Set(m.order ? left.slice(0, 1) : left);   // (in order: only the next one)
  }
  updateInserts(g, time) {
    this.updateFlow(g, time);
    const I = this.inserts;
    const blink = (on, rate = 6) => (on ? 0.5 + 0.5 * Math.sign(Math.sin(time * rate)) : 0);
    const set = (id, v) => { if (I[id]) I[id].m.emissiveIntensity = v * 3.2 * this.gi; };
    if (!g) return;
    const tilted = this.t.tilted;
    if (tilted) { for (const k in I) I[k].m.emissiveIntensity = 0; return; }
    const need = g.mission?.need, tw = this.tourWants(g);
    g.lanes.forEach((on, i) => set('lane' + i, on ? 1 : g.skillOpen && g.skillLane === i ? blink(true, 10) : 0.05));
    g.crystals.forEach((on, i) => set('crystal' + i, on ? 1 : 0.08));
    [0, 1].forEach((i) => set('lock' + i, g.multiball ? blink(true, 12) : i < g.locks ? 1 : 0.06));
    set('vault', g.spellLit || need === 'vault' ? blink(true, 7) : 0.06);
    set('ramp', need === 'ramp' || need === 'major' || tw.has('ramp') ? blink(true, 8) : 0.3 + 0.2 * Math.sin(time * 3));
    set('orbitL', need === 'orbit' || need === 'spin' || need === 'major' || tw.has('orbitL') ? blink(true, 8) : 0.12);
    set('lift', this.t.liftLit ? blink(true, 5) : 0.05);
    set('kickback', this.t.kickbackLit ? 1 : 0.05);
    set('save', g.ballSave > 0 ? (g.ballSave < 2 ? blink(true, 12) : 1) : 0.05);
    // the three chapter lamps: fire = ramp, frost = orbits, storm = coils (and the finale)
    set('m_fire', need === 'ramp' || g.mission?.id === 'fire' ? blink(true, 6) : 0.1); set('m_frost', need === 'orbit' || g.mission?.id === 'frost' ? blink(true, 6) : 0.1); set('m_storm', need === 'bumper' || g.mission?.finale ? blink(true, 6) : 0.1);
    [2, 3, 4, 5, 6].forEach((x) => set('x' + x, g.bonusX >= x ? 1 : 0.06));
  }

  // render the ball's cube reflection: one face per frame
  // A lighter scene for slow graphics chips: one shadow map instead of two, small parts cast no
  // shadow (the ball, flippers, models and toys still do), no clearcoat gloss.
  // The shaders rebuild once (a short pause), so main.js switches it only between balls.
  setLite() {
    if (this.lite) return;
    this.lite = true;
    this.lampLow.castShadow = false;
    // (without bloom the glass tube loses its glow: a little more glass shows the ramp)
    Object.assign(this.M.glassTube, { opacity: 0.3, envMapIntensity: 0.9 });
    Object.assign(this.rampTubeM, { opacity: 0.3, envMapIntensity: 0.9 });
    this.tg.traverse((o) => {
      const m = o.material;
      if (o.isMesh && m?.isMeshPhysicalMaterial && m.clearcoat && !m.transparent) {   // (glass keeps its gloss: it is most of its look)
        m.clearcoat = 0; m.needsUpdate = true; }
    });
    this.liteShadows();
  }
  liteShadows() {
    const sphere = new THREE.Sphere();
    this.tg.traverse((o) => {
      if (!o.isMesh || !o.castShadow || this.ballMeshes.includes(o)) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      sphere.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
      if (!o.userData.glb && sphere.radius < 30) o.castShadow = false;
    });
  }

  updateReflection(renderer) {
    const live = this.ballMeshes.find((m) => m.visible);
    if (!live) return;
    const cc = this.cubeCam;
    live.getWorldPosition(cc.position);
    if (cc.coordinateSystem !== renderer.coordinateSystem) { cc.coordinateSystem = renderer.coordinateSystem; cc.updateCoordinateSystem(); }
    cc.updateMatrixWorld(true);
    const vis = this.ballMeshes.map((m) => m.visible);
    this.ballMeshes.forEach((m) => (m.visible = false));
    const glassVis = this.glass.visible; this.glass.visible = false;
    const prev = renderer.getRenderTarget(), prevTM = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    // the ball sees a lit workshop (cabinet lamps, backglass) above, not the black void
    const bg = this.scene.background, fog = this.scene.fog;
    this.scene.background = this.scene.environment; this.scene.backgroundIntensity = 1.8 * Math.max(0.15, this.gi); this.scene.fog = null;
    const cam = cc.children[this.cubeFace];
    renderer.setRenderTarget(this.cubeRT, this.cubeFace);
    renderer.render(this.scene, cam);
    renderer.setRenderTarget(prev); renderer.toneMapping = prevTM;
    this.scene.background = bg; this.scene.fog = fog;
    this.ballMeshes.forEach((m, i) => (m.visible = vis[i]));
    this.glass.visible = glassVis;
    this.cubeFace = (this.cubeFace + 1) % 6;
  }

  // world position of a table point (for score pops / camera fits)
  toWorld(x, y, h = 0, out = new THREE.Vector3()) {
    out.set(x, h, -y);
    return out.applyMatrix4(this.tg.matrixWorld);
  }

  // -------------------------------------------------------------- event FX
  onTable(e) {
    const fx = this.fx;
    switch (e.type) {
      case 'bumper': {
        if (e.world === 'deck') {
          this.deckBumper.flash = 1; fx.emit(this.deckBumper.pos, { n: 14, color: 0x80f0ff, speed: 260, life: 0.5, size: 5 });
          const cb = L.DECK.bumpers[0];
          this.zap(V(cb.x, cb.y, 0), e.ball ? V(e.ball.x, e.ball.y, L.DECK_H + 13.5) : null, cb.r, L.DECK_H);
          break;
        }
        const b = this.bumpers.find((q) => q.id === e.id); if (!b) break;
        b.flash = 1;
        if (e.ball) { const dx = b.g.position.x - e.ball.x, dz = b.g.position.z + e.ball.y, l = Math.hypot(dx, dz) || 1; b.jolt.set((dx / l) * 2.5, (dz / l) * 2.5); }
        fx.shockwave(new THREE.Vector3(b.g.userData.x0 ?? b.g.position.x, 0.6, b.g.userData.z0 ?? b.g.position.z), 0x9a8cff, 70, 0.35);
        fx.emit(b.pos, { n: 16, color: 0xb0c8ff, speed: 320, life: 0.45, size: 5 });
        this.zap(new THREE.Vector3(b.g.userData.x0 ?? b.g.position.x, 0, b.g.userData.z0 ?? b.g.position.z), e.ball ? V(e.ball.x, e.ball.y, 13.5) : null, b.r);
        const others = this.bumpers.filter((q) => q !== b);
        for (const o of others) if (Math.random() < 0.7) fx.arc(b.pos, o.pos, 0xb8a8ff, 0.18, 10);
        this.coilFlash = 1;   // the violet nest light over the coils flares
        break;
      }
      case 'sling': {
        const s = this.slings.find((q) => q.id === e.id); if (!s) break;
        s.flash = 1;
        fx.emit(s.mid, { n: 6, color: 0x8a847a, speed: 80, up: 0.5, life: 0.7, gravity: 0, size: 8, grow: 14, drag: 2, alpha: 0.18 });
        this.slingZap(s, e.ball ? V(e.ball.x, e.ball.y, 13.5) : null);
        break;
      }
      case 'standup': {
        if (e.world === 'deck') { const r = this.runeTabs[Number(e.id.slice(4))]; if (r) r.flash = 1; break; }
        const c = this.crystals[Number(e.id.slice(7))]; if (c) c.flash = 1;
        if (e.ball) fx.emit(V(e.ball.x, e.ball.y, 20), { n: 14, color: 0xd0a0ff, speed: 200, life: 0.6, size: 5 });
        break;
      }
      case 'drop':
        if (e.ball) fx.emit(V(e.ball.x, e.ball.y + 10, 18), { n: 22, color: 0xffc040, speed: 280, life: 0.7, size: 4 });
        break;
      case 'reactorHit': this.plasmaU.flash.value = Math.min(1, this.plasmaU.flash.value + 0.5); break;
      case 'spinner': this.spinVel += Math.min(40, e.spins * 2.2) * Math.sign(e.ball?.vy || 1); break;
      case 'kickback': this.kickT = 1; break;
      case 'saucer':
        if (e.id === 'inkwell') fx.emit(this.inkwellPos, { n: 18, color: 0x40a0ff, speed: 120, up: 0.9, life: 0.8, size: 6 });
        break;
      case 'liftStart': fx.emit(V(425, 555, 10), { n: 26, color: 0x60b0ff, speed: 160, up: 0.9, life: 0.8, size: 5 }); break;
      case 'drain': this.liquidU.splash.value = 1; break;
      case 'launch': fx.emit(V(506, 70, 10), { n: 6, color: 0x8a847a, speed: 60, up: 0.4, life: 0.7, gravity: 0, size: 8, grow: 12, alpha: 0.18 }); break;
    }
  }
  // a shot of a tour step found: chapter I turns the gear wall a notch and Cinder stirs; chapter II
  // lights the lantern beside it; chapter III lines up a planet (the second sends light to the orbits)
  tourHit(u) {
    if (u.id === 'wind') {   // lightning strikes the lane, then Cinder roars and blasts it with fire: the gear wall turns a notch
      const sp = this.beaconSpots[u.shot] ?? [244, 500, 0], p = V(sp[0], sp[1], (sp[2] ?? 0) + 6), last = u.n === u.of;
      this.strike(p, last);
      this.later(0.35, () => {
        this.roarT = Math.max(this.roarT, 1.1); this.lash = 1; this.onFx?.('fire');
        this.startJet(p.clone(), false, last ? 1.8 : 1.4, () => {
          this.fx.emit(p, { n: last ? 90 : 55, color: 0xff8a20, speed: last ? 300 : 220, up: 0.9, life: 1, gravity: -60, size: 10, grow: 8, drag: 1.4, alpha: 1 });
          this.fx.emit(p, { n: 30, color: 0xffe080, speed: 160, up: 0.6, life: 0.6, gravity: 200, size: 6, alpha: 1 });
          this.fx.shockwave(p.clone(), 0xff8a30, last ? 160 : 110, 0.7);
          this.flash(p, 0xffa040, last ? 360 : 260, 0.6);
          this.gearKick = (this.gearKick ?? 0) + 1; this.snort(true);
          this.wake.pop[0] = Math.max(this.wake.pop[0], 0.8); this.wake.pop[3] = Math.max(this.wake.pop[3], 0.7);
          this.tg.position.x += 4; this.tg.position.z += 3;
        });
      });
    }
    const i = LANTERN_OF[u.shot];
    if ((u.id === 'fire' || u.id === 'dark') && i != null) this.flamePillar(this.lanternPos[i], i);
    if (u.id === 'frost') {
      const p = this.orreryPoint();
      this.flash(p, 0xd8f0ff, 160, 0.4);
      this.fx.emit(p, { n: 40, color: 0xd8f0ff, speed: 150, up: 0.5, life: 1.2, gravity: 40, size: 5, drag: 0.6, alpha: 0.9 });
      if (u.n === u.of) this.starBeam(p);
    }
  }
  // run fn after sec seconds of table time
  later(sec, fn) { (this.timers ??= []).push({ t: sec, fn }); }
  updateTimers(dt) {
    if (!this.timers?.length) return;
    for (const k of this.timers) k.t -= dt;
    const due = this.timers.filter((k) => k.t <= 0); this.timers = this.timers.filter((k) => k.t > 0);
    for (const k of due) k.fn();
  }
  // a bolt of lightning from high above down onto p (table units): a jagged bolt with branches,
  // a white flash that lights the room, a ring of sparks and a jolt of the table
  strike(p, big = false) {
    if (!this.boltSp) {
      this.boltCanvas = document.createElement('canvas'); this.boltCanvas.width = 128; this.boltCanvas.height = 512;
      this.boltTex = new THREE.CanvasTexture(this.boltCanvas);
      this.boltSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.boltTex, color: 0xd8e8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      this.boltSp.center.set(0.5, 0); this.boltSp.userData.noShadow = true; this.boltSp.renderOrder = 7; this.tg.add(this.boltSp);
    }
    // a fresh bolt each time: a jagged path from the top to the bottom, with forks
    const x = this.boltCanvas.getContext('2d'); x.clearRect(0, 0, 128, 512);
    const path = (x0, y0, y1, w, fork) => {
      const pts = [[x0, y0]]; let px = x0;
      for (let y = y0; y < y1; ) { y = Math.min(y1, y + 18 + Math.random() * 26); px = Math.max(8, Math.min(120, px + (Math.random() - 0.5) * 34)); pts.push([px, y]); }
      for (const [lw, col, blur] of [[w * 5, 'rgba(120,170,255,0.45)', 30], [w * 2.2, 'rgba(200,225,255,0.9)', 14], [w, '#fff', 6]]) {
        x.lineWidth = lw; x.strokeStyle = col; x.shadowColor = '#9cc4ff'; x.shadowBlur = blur; x.lineJoin = 'round';
        x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke();
      }
      if (fork) for (const [a, b] of pts) if (b > 60 && b < y1 - 80 && Math.random() < 0.22) path(a, b, b + 60 + Math.random() * 120, w * 0.5, false);
      return pts;
    };
    path(64 + (Math.random() - 0.5) * 30, 0, 506, big ? 7 : 5.5, true);
    this.boltTex.needsUpdate = true;
    this.boltSp.position.copy(p); this.boltSp.scale.set(big ? 260 : 210, big ? 900 : 720, 1); this.boltAge = 0;
    this.boltT = big ? 0.55 : 0.4;
    this.boltK = big ? 1.3 : 1;
    this.flash(p, 0xe0ecff, big ? 420 : 300, 0.35);
    this.fx.shockwave(p.clone(), 0xbfdcff, big ? 150 : 100, 0.5);
    this.fx.emit(p, { n: big ? 70 : 45, color: 0xcfe4ff, speed: 280, up: 0.6, life: 0.6, gravity: 300, size: 5, drag: 1, alpha: 1 });
    for (let i = 0; i < (big ? 5 : 3); i++) { const a = Math.random() * Math.PI * 2, r = 40 + Math.random() * 40; this.fx.arc(p.clone(), p.clone().add(new THREE.Vector3(Math.cos(a) * r, 2, Math.sin(a) * r)), 0xcfe4ff, 0.3, 10); }
    this.tg.position.x += (Math.random() - 0.5) * 10; this.tg.position.z += big ? 8 : 5;
    this.onFx?.(big ? 'thunderBig' : 'thunder');
  }
  updateBolt(dt) {
    if (!this.boltSp || this.boltT == null) return;
    this.boltT -= dt;
    // it flickers: on, a stutter, on again, then gone
    this.boltAge += dt;
    this.boltSp.material.opacity = this.boltT <= 0 ? 0 : this.boltAge < 0.12 || Math.random() > 0.25 ? 1 : 0.25;
    this.boltSp.visible = this.boltT > 0;
    if (this.boltT <= 0) this.boltT = null;
  }
  // a spark that flies in an arc from a = (table units) to b, trailing gold, and wakes Cinder a little on arrival
  launchComet(a, b, color = null, onArrive = null) {
    if (!this.cometM) {
      this.cometM = new THREE.SpriteMaterial({ map: T.softDot(), color: 0xffe0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      this.comets = [];
    }
    const s = new THREE.Sprite(color == null ? this.cometM : this.cometM.clone()); s.scale.setScalar(46); s.userData.noShadow = true; this.tg.add(s);
    if (color != null) s.material.color.setHex(color);
    const c = a.clone().lerp(b, 0.5); c.y = Math.max(a.y, b.y) + (color == null ? 160 : 90);
    this.comets.push({ s, a: a.clone(), b: b.clone(), c, t: 0, color, onArrive });
  }
  updateComets(dt) {
    if (!this.comets) return;
    for (const k of this.comets) {
      k.t = Math.min(1, k.t + dt / 1.1);
      const u = k.t * k.t * (3 - 2 * k.t), v = 1 - u;
      k.s.position.set(v * v * k.a.x + 2 * v * u * k.c.x + u * u * k.b.x, v * v * k.a.y + 2 * v * u * k.c.y + u * u * k.b.y, v * v * k.a.z + 2 * v * u * k.c.z + u * u * k.b.z);
      this.fx.emit(k.s.position, { n: 2, color: k.color ?? (Math.random() < 0.5 ? 0xffc040 : 0xfff0c0), speed: 30, up: 0.3, life: 0.5, gravity: 60, size: 5, alpha: 0.9 });
      if (k.t >= 1 && k.onArrive) { this.tg.remove(k.s); if (k.color != null) k.s.material.dispose(); k.onArrive(); continue; }
      if (k.t >= 1) {
        this.tg.remove(k.s);
        this.fx.emit(k.b, { n: 40, color: 0xffb040, speed: 200, up: 0.5, life: 0.8, gravity: 120, size: 7, alpha: 1 });
        this.flash(k.b, 0xffa040, 220, 0.5);
        this.gearKick = (this.gearKick ?? 0) + 1; this.snort(true);
        this.wake.pop[0] = Math.max(this.wake.pop[0], 0.8); this.wake.pop[3] = Math.max(this.wake.pop[3], 0.7);
      }
    }
    this.comets = this.comets.filter((k) => k.t < 1);
  }
  // a chapter's count moved (before its step moves on): the props answer the shot
  missionMoved(m) {
    if (m.id === 'fire' && m.need === 'bumper') {   // the bellows puff: embers from the furnace, steam from the boiler; the last one blows it
      this.wake.pop[1] = Math.max(this.wake.pop[1], 0.25);
      this.boilerPuff(m.got >= m.count ? 0 : 1);
      if (m.got >= m.count) this.boilerBlow();
      this.fx.emit(this.furnaceGlow.position, { n: 14, color: 0xff7a20, speed: 90, up: 1, life: 0.9, gravity: -20, size: 5, drag: 0.6, alpha: 0.9 });
    }
    if (m.id === 'fire' && m.need === 'ramp') {   // a fireball rolls up the glass and bursts at the top
      this.fireball = { t: 0 }; this.onFx?.('fireball');
      for (let k = 0; k < this.rampPts.length; k += 3) this.fx.emit(this.rampPts[k], { n: 3, color: k % 2 ? 0xffa040 : 0xff6020, speed: 40, up: 1, life: 0.8, gravity: -30, size: 5, alpha: 0.9 });
    }
    if (m.id === 'ink' && m.need === 'drop') this.inkGeyser(m.got >= m.count);   // each gear target: a geyser of glowing ink from the inkwell
    if (m.id === 'ink' && m.need === 'rune') this.runeFire(m);
    if (m.id === 'ink' && m.need === 'vault') this.grimoireSlam();   // sealed: the grimoire slams shut
    if (m.id === 'reactor' && m.need === 'lock') this.reactorStorm();
    if (m.id === 'reactor' && m.need === 'jackpot') this.strike(this.reactorTop(), true);
    if (m.id === 'reactor' && m.need === 'vault') this.ballLightningHit();
    if (m.id === 'dark' && m.need === 'flame') this.flamePillar(this.spotPoint(m.lit ?? 'ramp'));
    if (m.id === 'potion' && m.need === 'crystal' && m.recipe?.length) {   // the colour flies from its crystal into the vat (all three: the great orb)
      const i = m.recipe[m.recipe.length - 1], hex = POTION_COLOURS[i].hex, sp = this.beaconSpots['crystal' + i] ?? this.beaconSpots.crystals;
      for (let k = 0; k < 3; k++) this.later(k * 0.1, () => this.fx.arc(V(sp[0], sp[1], 24), V(92, 92, 44), hex, 0.35, 22));
      if (m.got >= m.count) this.later(0.5, () => this.greatOrb());
      this.launchComet(V(sp[0], sp[1], 24), V(92, 92, 40), hex, () => {
        this.liquidU.splash.value = 1;
        this.fx.emit(V(92, 92, 40), { n: 30, color: hex, speed: 110, up: 1, life: 1.1, gravity: 90, size: 6, alpha: 0.95 });
      });
    }
    if (m.id === 'potion' && m.need === 'reactor') {   // the potion is poured: it arcs from the vat into the reactor
      const hex = this.vatCol.getHex();
      this.liquidU.splash.value = 1;
      this.launchComet(V(92, 92, 44), V(L.REACTOR.x, L.REACTOR.y, 40), hex, () => { this.plasmaU.flash.value = 1; this.flash(V(L.REACTOR.x, L.REACTOR.y, 40), hex, 260, 0.7); this.lightPillar(V(L.REACTOR.x, L.REACTOR.y, 0), hex); this.onFx?.('beam'); });
    }
    if (m.id === 'potion' && m.need === 'bumper') {   // the coils heat the vat: it spits and steams; boiled, it foams over
      this.liquidU.splash.value = Math.max(this.liquidU.splash.value, 0.6);
      if (m.got >= m.count) this.foamOver();
      this.fx.emit(V(92, 92, 44), { n: 10, color: 0xd8d0e8, speed: 40, up: 1, life: 1.6, gravity: -10, size: 10, grow: 16, drag: 0.8, alpha: 0.12 });
    }
    if (m.id === 'frost' && m.need === 'spin') {   // the spinner cracks the ice off the orrery: shards fly; thawed, it shatters
      const p = this.orreryPoint(), done = m.got >= m.count;
      this.fx.emit(p, { n: done ? 140 : 6, color: Math.random() < 0.5 ? 0xe8f8ff : 0xa8d8ff, speed: done ? 320 : 170, up: 0.4, life: done ? 1.4 : 0.9, gravity: 380, size: done ? 6 : 4, drag: 0.4, alpha: 1 });
      if (done) { this.flash(p, 0xd8f0ff, 320, 0.6); this.fx.shockwave(p.clone().setY(2), 0xbfe6ff, 140, 0.7); this.tg.position.z += 4; this.onFx?.('shatter'); }
    }
    if (m.id === 'frost' && m.need === 'orbit') {   // each orbit doubles the orrery's spin, with a rising whine
      const p = this.orreryPoint();
      this.fx.emit(p, { n: 20 + 8 * m.got, color: 0xffd080, speed: 160 + 30 * m.got, up: 0.3, life: 0.9, gravity: 200, size: 5, alpha: 1 });
      this.flash(p, 0xffd890, 120 + 30 * m.got, 0.4); this.onFx?.('whine', m.got);
    }
  }
  // ---- chapters V to VIII
  spotPoint(id, h = 10) { const sp = this.beaconSpots[id] ?? [244, 500, 0]; return V(sp[0], sp[1], (sp[2] ?? 0) + h); }
  reactorTop() { return V(L.REACTOR.x, L.REACTOR.y, 70); }
  // V: a geyser of glowing ink from the inkwell; its drops land as blots that fade
  inkGeyser(big) {
    const p = this.inkwellPos;
    for (let k = 0; k < (big ? 6 : 3); k++) this.later(k * 0.07, () => this.fx.emit(p, { n: 22, dir: new THREE.Vector3(0, 1, 0), spread: 0.25, color: k % 2 ? 0x3a70ff : 0x80b0ff, speed: big ? 420 : 320, life: 1.2, gravity: 420, size: 8, drag: 0.3, alpha: 1 }));
    for (let k = 0; k < (big ? 9 : 5); k++) this.later(0.5 + Math.random() * 0.5, () => this.inkBlot(V(p.x + (Math.random() - 0.5) * 300, p.z * -1 + (Math.random() - 0.3) * 260, 1.2)));
    this.flash(p, 0x5a90ff, big ? 260 : 170, 0.5); this.wake.pop[4] = Math.max(this.wake.pop[4], 0.5);
    this.onFx?.('geyser');
  }
  inkBlot(p) {
    if (!this.blotTex) {
      const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
      for (let k = 0; k < 9; k++) { const a = Math.random() * 6.28, r = k ? 8 + Math.random() * 14 : 0, cx = 32 + Math.cos(a) * r, cy = 32 + Math.sin(a) * r, rr = k ? 5 + Math.random() * 7 : 16; const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.7, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }
      this.blotTex = new THREE.CanvasTexture(c); this.blots = [];
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.blotTex, color: 0x3a70ff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    m.position.copy(p); m.rotation.y = Math.random() * 6.28; m.scale.setScalar(26 + Math.random() * 26); m.userData.noShadow = true; m.renderOrder = 4; this.tg.add(m);
    this.blots.push({ m, t: 7 });
    this.fx.emit(p, { n: 8, color: 0x5a90ff, speed: 90, up: 0.5, life: 0.5, gravity: 200, size: 4, alpha: 1 });
  }
  updateBlots(dt) {
    if (!this.blots?.length) return;
    for (const b of this.blots) { b.t -= dt; b.m.material.opacity = Math.min(0.9, b.t / 3) * this.gi * 4; }
    for (const b of this.blots.filter((q) => q.t <= 0)) { this.tg.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); }
    this.blots = this.blots.filter((q) => q.t > 0);
  }
  // V: a rune written in blue fire; a stream of ink snakes from it up to the grimoire
  runeFire(m) {
    const i = m.order ? m.order[Math.max(0, m.got - 1)] : 0, p = this.spotPoint('rune' + i, 4);
    for (let k = 0; k < 4; k++) this.later(k * 0.07, () => this.fx.emit(p, { n: 18, dir: new THREE.Vector3(0, 1, 0), spread: 0.3, color: k % 2 ? 0x4a8aff : 0xa0c8ff, speed: 180, life: 0.8, gravity: -80, size: 9, grow: 6, drag: 1.2, alpha: 1 }));
    this.flash(p, 0x6aa0ff, 200, 0.5);
    const bp = this.tg.worldToLocal(this.book.getWorldPosition(new THREE.Vector3()));
    this.launchComet(p, bp, 0x3a70ff, () => { this.bookSlam = 0.3; this.flash(bp, 0x6aa0ff, 220, 0.5); this.fx.emit(bp, { n: 30, color: 0x6aa0ff, speed: 160, life: 0.8, gravity: 60, size: 5, alpha: 1 }); });
    this.onFx?.('runeFire');
  }
  grimoireSlam() {
    const bp = this.tg.worldToLocal(this.book.getWorldPosition(new THREE.Vector3()));
    this.bookSlam = 2.2; this.flash(bp, 0xbfd8ff, 420, 0.8);
    this.fx.shockwave(bp.clone().setY(3), 0x8ab8ff, 220, 0.8); this.fx.emit(bp, { n: 80, color: 0x8ab8ff, speed: 300, up: 0.4, life: 1, gravity: 100, size: 6, alpha: 1 });
    this.tg.position.z += 7; this.onFx?.('boom');
  }
  // V and VII: the Still's darkness creeps in from the edges of the table
  updateFog(dt, time, g) {
    const m = g?.mission;
    let k = 0;
    if (m?.id === 'ink' && m.stepI === 2) k = Math.min(1, (this.smudgeT = (this.smudgeT ?? 0) + dt) / 20);   // (the Still smudges the page: it thickens the longer it takes)
    else this.smudgeT = 0;
    if (m?.id === 'dark') k = m.need === 'shadow' ? 0.8 + 0.2 * Math.min(1, (this.shadowAge ?? 0) / 12) : m.need === 'tour' ? 0.8 - 0.12 * m.done.length : 0.85;
    if (this.t.tilted || g?.over) k = 0;
    this.fogK = (this.fogK ?? 0) + (k - (this.fogK ?? 0)) * Math.min(1, dt * 1.5);
    if (!this.fogSp) {
      if (this.fogK < 0.01) return;
      // a cloudy smoke texture: many soft puffs, so the fog billows instead of showing round blobs
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * 6.28, r = Math.random() * 24, cx = 64 + Math.cos(a) * r, cy = 64 + Math.sin(a) * r, rr = 14 + Math.random() * 22;
        const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rr); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      }
      x.globalCompositeOperation = 'destination-in';   // (fade it to nothing well inside the edges: no square corners)
      const mask = x.createRadialGradient(64, 64, 20, 64, 64, 62); mask.addColorStop(0, '#fff'); mask.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = mask; x.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(c);
      this.fogSp = [];
      const mk = (glow, side, j) => {
        // flat layers lying over the table, like ground fog (upright sprites cut into the table and showed hard edges)
        const s = new THREE.Mesh(this.fogGeo ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, color: glow ? 0x5a24a0 : 0x050208, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
        s.userData = { noShadow: true, side, j, glow, ph: Math.random() * 6.28 }; s.renderOrder = glow ? 7 : 6; this.tg.add(s); this.fogSp.push(s);
      };
      for (let j = 0; j < 8; j++) { mk(false, -1, j); mk(false, 1, j); }   // along the left and right rails
      for (let j = 0; j < 6; j++) mk(false, 0, j);                         // across the back
      for (let j = 0; j < 6; j++) { mk(true, -1, j); mk(true, 1, j); }     // a faint violet glow along the fog's front
    }
    const f = this.fogK;
    for (const s of this.fogSp) {
      const { side, j, ph, glow } = s.userData, w = Math.sin(time * 0.45 + ph), reach = f * 120 + (glow ? 70 : 0);
      const x = side ? 244 + side * (270 - reach - 16 * w) : 40 + j * 82 + 24 * w;
      const y = side ? 120 + j * (glow ? 150 : 110) + 26 * Math.sin(time * 0.3 + ph) : 930 - f * 110 - 20 * w;
      const sc = (glow ? 190 : 300) + 50 * Math.sin(time * 0.6 + ph);
      s.position.copy(V(x, y, glow ? 3 : 6 + (j % 3) * 9)); s.scale.set(sc, 1, sc); s.rotation.y = time * 0.12 * (j % 2 ? 1 : -1) + ph;
      s.material.opacity = glow ? f * (0.3 + 0.12 * Math.sin(time * 1.3 + ph)) : f * 0.97; s.visible = f > 0.01;
    }
    if (f > 0.2 && Math.random() < dt * 22 * f) {   // violet wisps curl inward from the dark
      const side = Math.random() < 0.5 ? -1 : 1, q = V(244 + side * (230 - f * 90), 120 + Math.random() * 760, 16);
      this.fx.emit(q, { n: 1, dir: new THREE.Vector3(-side, 0.15, 0), spread: 0.5, color: Math.random() < 0.5 ? 0x7a3ac0 : 0x3a1a70, speed: 55, life: 2.4, gravity: -5, size: 14, grow: 16, drag: 0.35, alpha: 0.45 });
    }
  }

  // VI: the three colours gathered: a great orb rises over the crystals, then lightning hurls it into the cauldron
  greatOrb() {
    if (!this.orbSp) {
      this.orbSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.softDot(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      this.orbSp.userData.noShadow = true; this.orbSp.renderOrder = 7; this.tg.add(this.orbSp);
    }
    const c = this.spotPoint('crystals', 30);
    this.orb = { t: 0, a: c, top: V(214, 440, 150), vat: V(92, 92, 44) };   // (it floats forward to hover over the middle of the table, big and close)
    this.onFx?.('orb');
  }
  updateOrb(dt, time) {
    const o = this.orb; if (!o) return;
    o.t += dt;
    const cols = POTION_COLOURS.map((c) => c.hex), col = new THREE.Color(cols[Math.floor(time * 8) % 3]);
    this.orbSp.visible = true;
    if (o.t < 1.6) {   // rising and swelling, the three colours swirling in it
      const k = o.t / 1.6; this.orbSp.position.lerpVectors(o.a, o.top, k * (2 - k)); this.orbSp.scale.setScalar((40 + 200 * k) * (1 + 0.06 * Math.sin(time * 23)));   // (it swells huge, and throbs)
      this.orbSp.material.color.copy(col).lerp(new THREE.Color(0xffffff), 0.3);
      if (Math.random() < dt * 40) this.fx.emit(this.orbSp.position, { n: 3, color: cols[Math.floor(Math.random() * 3)], speed: 220, life: 0.7, gravity: 0, size: 7, alpha: 1 });
      if (Math.random() < dt * 10) this.fx.arc(this.orbSp.position.clone(), o.a.clone(), cols[Math.floor(Math.random() * 3)], 0.2, 22);
      return;
    }
    const k = Math.min(1, (o.t - 1.6) / 0.45);   // hurled down into the cauldron
    this.orbSp.position.lerpVectors(o.top, o.vat, k * k); this.orbSp.scale.setScalar(240 - 110 * k);
    this.fx.arc(this.orbSp.position.clone(), o.top.clone(), 0xffffff, 0.1, 20);
    if (k >= 1) {
      this.orb = null; this.orbSp.visible = false;
      this.liquidU.splash.value = 1; this.strike(o.vat, true);
      for (const c of cols) this.fx.emit(o.vat, { n: 50, color: c, speed: 300, up: 0.7, life: 1.3, gravity: 200, size: 7, alpha: 1 });
      this.fx.shockwave(o.vat.clone().setY(2), 0xffffff, 200, 0.8);
    }
  }
  foamOver() {   // the cauldron boils over: foam spills down its sides
    for (let k = 0; k < 8; k++) this.later(k * 0.12, () => { const a = Math.random() * 6.28, r = this.vatR ?? 22; this.fx.emit(V(92 + Math.cos(a) * r, 92 + Math.sin(a) * r, (this.vatLevel ?? 32) + 4), { n: 14, dir: new THREE.Vector3(Math.cos(a), 0.6, -Math.sin(a)), spread: 0.4, color: this.vatCol.getHex(), speed: 90, life: 1.2, gravity: 160, size: 8, grow: 4, alpha: 0.9 }); });
    this.flash(V(92, 92, 44), this.vatCol.getHex(), 240, 0.6); this.onFx?.('boil');
  }
  // a tall column of coloured light
  lightPillar(p, hex) {
    if (!this.pillarSp) {
      this.pillarSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.softDot(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      this.pillarSp.center.set(0.5, 0.1); this.pillarSp.userData.noShadow = true; this.pillarSp.renderOrder = 7; this.tg.add(this.pillarSp);
    }
    this.pillarSp.material.color.setHex(hex); this.pillarSp.position.copy(p); this.pillarT = 1.6;
    for (let k = 0; k < 6; k++) this.later(k * 0.1, () => this.fx.emit(p.clone().setY(20), { n: 16, dir: new THREE.Vector3(0, 1, 0), spread: 0.12, color: hex, speed: 420, life: 1, gravity: 0, size: 7, drag: 0.4, alpha: 1 }));
  }
  updatePillar(dt) {
    if (this.pillarT == null) return;
    this.pillarT -= dt; const k = Math.max(0, this.pillarT / 1.6);
    this.pillarSp.visible = k > 0; this.pillarSp.scale.set(90 * (0.6 + 0.4 * k), 700 * Math.min(1, (1.6 - this.pillarT) * 4), 1); this.pillarSp.material.opacity = k;
    if (k <= 0) this.pillarT = null;
  }
  // VIII: the reactor charging throws arcs to the coils and the boiler; the lock is a lightning storm
  updateReactorArcs(dt, g) {
    const m = g?.mission; if (m?.id !== 'reactor' || this.t.tilted) return;
    const k = m.need === 'charged' ? g.charge : m.need === 'lock' ? 1 : m.need === 'jackpot' ? 0.7 : 0;
    if (k > 0.1 && Math.random() < dt * 5 * k) { const to = Math.random() < 0.6 ? this.spotPoint('coils', 30) : this.boilerTop.clone(); this.fx.arc(this.reactorTop(), to, 0x9fd8ff, 0.18, 26); this.onFx?.('zap'); }
    // the Vault step: the reactor's spark waits at the Vault as ball lightning
    const ball = m.need === 'vault';
    if (ball && !this.ballLt) { this.ballLt = { p: this.reactorTop(), t: 0 }; }
    if (!ball) this.ballLt = null;
    if (this.ballLt) this.updateBallLightning(dt);
  }
  updateBallLightning(dt) {
    const b = this.ballLt, to = this.spotPoint('vault', 26);
    if (!this.ballLtSp) { this.ballLtSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.softDot(), color: 0xbfe4ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); this.ballLtSp.userData.noShadow = true; this.ballLtSp.renderOrder = 7; this.tg.add(this.ballLtSp); }
    b.t = Math.min(1, b.t + dt / 1.4);
    const P = this.ballLtSp.position.lerpVectors(this.reactorTop(), to, b.t * (2 - b.t)); P.y += Math.sin(b.t * Math.PI) * 80;
    this.ballLtSp.visible = true; this.ballLtSp.scale.setScalar(44 + 12 * Math.random());
    if (Math.random() < dt * 14) { const a = Math.random() * 6.28; this.fx.arc(P.clone(), P.clone().add(new THREE.Vector3(Math.cos(a) * 34, (Math.random() - 0.3) * 30, Math.sin(a) * 34)), 0xcfe8ff, 0.12, 10); }
  }
  ballLightningHit() {
    const p = this.spotPoint('vault', 20); this.ballLt = null; if (this.ballLtSp) this.ballLtSp.visible = false;
    this.strike(p, true); this.fx.emit(p, { n: 80, color: 0xcfe8ff, speed: 300, up: 0.5, life: 1, gravity: 120, size: 6, alpha: 1 });
  }
  reactorStorm() {
    const from = this.reactorTop(), ids = ['orbitL', 'orbitR', 'ramp', 'vault', 'crystals', 'drops', 'coils', 'lift', 'lanes'];
    this.strike(from, true);
    ids.forEach((id, k) => this.later(0.15 + k * 0.12, () => { const q = this.spotPoint(id, 8); for (let j = 0; j < 2; j++) this.fx.arc(from.clone(), q, 0xbfe0ff, 0.3, 30); this.flash(q, 0xbfe0ff, 140, 0.3); this.fx.emit(q, { n: 16, color: 0xcfe8ff, speed: 180, life: 0.5, gravity: 200, size: 4, alpha: 1 }); this.onFx?.('zap'); }));
  }
  // ---- chapter II: the boiler on the right
  updateBoiler(dt, time, target) {
    if (!this.boilerMats) {   // its own materials, so it can glow red-hot alone (taken once chapter II needs them: the model is in by then)
      if (target <= 0) return;
      this.boilerMats = []; this.boilerBase = this.boiler.position.clone();
      this.boiler.traverse((o) => { if (o.isMesh && o.visible !== false && o.material?.emissive) { o.material = o.material.clone(); o.material.userData.e0 = o.material.emissive.clone().multiplyScalar(o.material.emissiveIntensity ?? 1); o.material.emissiveIntensity = 1; this.boilerMats.push(o.material); } });
      this.boilerP = 0;
    }
    this.boilerP += (target - this.boilerP) * Math.min(1, dt * 2);
    const p = this.boilerP, blow = Math.max(0, this.boilerBlowT ?? 0);
    this.boilerBlowT = blow - dt;
    const heat = (p * (0.35 + 0.15 * Math.sin(time * 9)) + blow * 0.4) * Math.max(0.3, this.gi);   // red-hot: added to the boiler's own glow
    for (const m of this.boilerMats) m.emissive.setRGB(m.userData.e0.r + heat, m.userData.e0.g + heat * 0.22, m.userData.e0.b + heat * 0.05);
    const sh = (p * p * 1.6 + blow * 2.5) * Math.sin(time * 61);
    this.boiler.position.set(this.boilerBase.x + sh, this.boilerBase.y, this.boilerBase.z + sh * 0.6 * Math.sin(time * 47));
    if (p > 0.05 && Math.random() < dt * 18 * p) this.boilerPuff(0.3);
    if (blow > 0) {   // the eruption: a column of steam with fire in it from the chimney
      this.fx.emit(this.boilerTop, { n: 3, color: 0xd8d4cc, speed: 260, up: 1, spread: 0.15, life: 1.2, gravity: 30, size: 14, grow: 30, drag: 0.6, alpha: 0.18 });
      this.fx.emit(this.boilerTop, { n: 2, color: Math.random() < 0.5 ? 0xff7a20 : 0xffc040, speed: 300, up: 1, life: 0.7, gravity: -40, size: 9, grow: 6, drag: 0.8, alpha: 1 });
    }
  }
  boilerPuff(k) {   // steam hisses out of a rivet
    const a = Math.random() * Math.PI * 2, b = this.boiler.position;
    const p = new THREE.Vector3(b.x + Math.cos(a) * 26, 20 + Math.random() * 60, b.z + Math.sin(a) * 26);
    this.fx.emit(p, { n: 3 + Math.round(6 * k), dir: new THREE.Vector3(Math.cos(a), 0.3, Math.sin(a)), spread: 0.3, color: 0xe0dcd4, speed: 90 + 80 * k, life: 1, gravity: 20, size: 8, grow: 18, drag: 1, alpha: 0.14 });
    if (k >= 1) this.onFx?.('hiss');
  }
  boilerBlow() {
    this.boilerBlowT = 1.8; this.onFx?.('whistle');
    this.flash(this.boilerTop, 0xffa040, 320, 0.7); this.fx.shockwave(this.boilerTop.clone().setY(2), 0xffa040, 140, 0.7);
    this.tg.position.x -= 5; this.tg.position.z += 5;
  }
  updateFireball(dt) {
    const f = this.fireball; if (!f) return;
    if (!this.fireballSp) {
      this.fireballSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.softDot(), color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      this.fireballSp.scale.setScalar(44); this.fireballSp.userData.noShadow = true; this.fireballSp.renderOrder = 7; this.tg.add(this.fireballSp);
    }
    f.t = Math.min(1, f.t + dt / 1.1);
    const P = this.rampPts, x = f.t * (P.length - 1), i = Math.min(P.length - 2, Math.floor(x)), p = P[i].clone().lerp(P[i + 1], x - i);
    this.fireballSp.visible = true; this.fireballSp.position.copy(p); this.fireballSp.scale.setScalar(40 + 10 * Math.sin(f.t * 40));
    this.tubeFlare = Math.max(this.tubeFlare, 0.6);
    this.fx.emit(p, { n: 4, color: Math.random() < 0.5 ? 0xff6a10 : 0xffc040, speed: 40, life: 0.6, gravity: -50, size: 12, grow: 10, drag: 1, alpha: 1 });
    if (f.t >= 1) {
      this.fireball = null; this.fireballSp.visible = false;
      this.tubeFlare = 1; this.wake.pop[1] = 1;
      this.fx.emit(p, { n: 90, color: 0xff8a20, speed: 280, up: 0.6, life: 1.1, gravity: -40, size: 11, grow: 8, drag: 1.2, alpha: 1 });
      this.fx.shockwave(p.clone(), 0xffa040, 160, 0.7); this.flash(p, 0xffa040, 380, 0.7);
      this.tg.position.z += 5; this.onFx?.('boom');
    }
  }
  // a lantern relit: a pillar of flame shoots up from it
  flamePillar(p, i) {
    if (i != null) this.lanternPop[i] = 1;
    for (let k = 0; k < 4; k++) this.later(k * 0.08, () => this.fx.emit(p, { n: 26, dir: new THREE.Vector3(0, 1, 0), spread: 0.18, color: k % 2 ? 0xffc040 : 0xff6a10, speed: 320, life: 0.8, gravity: -60, size: 11, grow: 8, drag: 1.4, alpha: 1 }));
    this.flash(p, 0xffa040, 260, 0.6); this.onFx?.('flare');
  }
  // ---- chapter III: the orrery above the reactor's core
  orreryPoint() { return this.orreryModel ? this.tg.worldToLocal(this.orreryModel.getWorldPosition(new THREE.Vector3())) : this.frostOrr.position.clone(); }
  updateOrreryFx(dt, time, sp, playing) {
    if (!playing || sp < 1.5) return;
    const c = this.orreryPoint(), a0 = this.orreryModel ? this.orreryModel.rotation.y : time * sp * 0.35;
    // the planets leave light trails, and sparks fly off the rings once it is a blur
    for (let k = 0; k < 3; k++) {
      const a = a0 * (1 + k * 0.4) + (k * Math.PI * 2) / 3, r = 20 + k * 12;
      this.fx.emit(new THREE.Vector3(c.x + Math.cos(a) * r, c.y + 4 - k * 2, c.z - Math.sin(a) * r), { n: 1, color: [0x8fd0ff, 0xffa060, 0x9be07a][k], speed: 4, life: 0.25 + Math.min(0.5, sp * 0.03), gravity: 0, size: 5, alpha: 0.9 });
    }
    if (sp > 4 && Math.random() < dt * sp * 3) {
      const a = Math.random() * Math.PI * 2;
      this.fx.emit(new THREE.Vector3(c.x + Math.cos(a) * 40, c.y, c.z - Math.sin(a) * 40), { n: 3, dir: new THREE.Vector3(-Math.sin(a), 0.2, -Math.cos(a)), spread: 0.3, color: 0xffd080, speed: 200, life: 0.5, gravity: 200, size: 3, alpha: 1 });
    }
  }
  // the planets aligned: a beam of starlight from the orrery up into the great clock
  starBeam(p) {
    const cp = this.tg.worldToLocal(this.clock.getWorldPosition(new THREE.Vector3()));
    for (let k = 0; k < 10; k++) this.later(k * 0.09, () => { this.fx.arc(p.clone(), cp.clone(), k % 2 ? 0xfff0c0 : 0xbfe6ff, 0.3, 18); if (k % 3 === 0) this.fx.emit(cp, { n: 20, color: 0xfff0c0, speed: 160, life: 0.8, gravity: 40, size: 5, alpha: 1 }); });
    this.flash(p, 0xfff0c0, 360, 0.8); this.later(0.25, () => this.flash(cp, 0xfff0c0, 300, 0.8));
    this.onFx?.('beam');
  }
  // ---- chapter IV: the race won: fireworks over the table
  fireworks() {
    const cols = [0xff4060, 0xffd040, 0x40c0ff, 0x80ff70, 0xd070ff, 0xffffff, 0xff9030];
    cols.forEach((col, k) => this.later(k * 0.32, () => {
      const x = 60 + Math.random() * 380, a = V(x, 60 + Math.random() * 60, 10), b = V(90 + Math.random() * 320, 260 + Math.random() * 360, 150 + Math.random() * 90);   // (over the middle of the table, under the score panel)
      this.onFx?.('rocket');
      this.launchComet(a, b, col, () => {
        this.fx.emit(b, { n: 110, color: col, speed: 260, up: 0, life: 1.5, gravity: 90, size: 6, drag: 0.9, alpha: 1 });
        this.fx.emit(b, { n: 40, color: 0xfff4d0, speed: 140, up: 0, life: 1, gravity: 60, size: 3, drag: 0.6, alpha: 1 });
        this.flash(b, col, 320, 0.5); this.onFx?.('pop');
      });
    }));
  }
  // the Derby: the horses are wound one step further ahead: the astrolabe flares, the gear wall turns a notch
  wound(head) {
    this.wake.pop[0] = 1; this.gearKick = (this.gearKick ?? 0) + 1;
    this.boilerPuff(1); this.fx.emit(this.boilerTop, { n: 24, color: 0xffd070, speed: 180, up: 1, life: 0.9, gravity: 240, size: 5, alpha: 1 });
    const sp = this.beaconSpots.orbitL, p = V(sp[0], sp[1], 30);
    this.flash(p, 0xffc860, 120 + head * 20, 0.4);
    this.fx.emit(p, { n: 20 + head * 6, color: 0xffd070, speed: 160, up: 0.8, life: 0.8, gravity: 200, size: 5, alpha: 1 });
  }
  // Lights Out, act 3: the Still's shadow, a slow violet-black smoke over one shot
  shadowAt(at) {
    if (!this.shadowSp) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d');
      for (let k = 0; k < 14; k++) {   // a lumpy cloud: overlapping soft blots
        const a = (k / 14) * Math.PI * 2, r = k ? 22 + (k % 3) * 8 : 0, cx = 64 + Math.cos(a) * r, cy = 64 + Math.sin(a) * r * 0.8, rr = k ? 26 : 44;
        const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
        gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      }
      const tex = new THREE.CanvasTexture(c);
      const mk = (col, blend, op) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: col, transparent: true, opacity: 0, depthWrite: false, blending: blend, toneMapped: false })); s.userData.noShadow = true; s.renderOrder = 6; this.tg.add(s); return s; };
      this.shadowRim = mk(0x9a50ff, THREE.AdditiveBlending, 0);   // a violet rim so it reads in the dark
      this.shadowSp = mk(0x08020e, THREE.NormalBlending, 0);
      this.shadowK = 0;
    }
    const sp = this.beaconSpots[at];
    if (!sp) return;
    const p = V(sp[0], sp[1], (sp[2] ?? 0) + 34);
    if (this.shadowK > 0.3 && this.shadowSp.position.distanceTo(p) > 1) for (let i = 0; i < 3; i++) this.fx.arc(this.shadowSp.position.clone(), p.clone(), 0x9a50ff, 0.5, 10);
    this.shadowSp.position.copy(p); this.shadowRim.position.copy(p); this.shadowAge = 0;
    this.fx.emit(p, { n: 26, color: 0x7a40c0, speed: 70, up: 0.6, life: 1.2, gravity: -10, size: 9, grow: 10, drag: 0.8, alpha: 0.5 });
  }
  shadowHit(at) {
    const sp = this.beaconSpots[at] ?? [244, 500, 0], p = V(sp[0], sp[1], (sp[2] ?? 0) + 30);
    this.flash(p, 0xffe0a0, 260, 0.7); this.fx.shockwave(p.clone(), 0xffe0a0, 120, 0.7);
    this.fx.emit(p, { n: 60, color: 0xc890ff, speed: 260, up: 0.7, life: 1, gravity: 80, size: 7, drag: 1, alpha: 1 });
    this.shadowBurst = 1; this.shadowAge = 0;
    for (let k = 0; k < 3; k++) this.later(k * 0.1, () => this.fx.emit(p, { n: 30, color: k % 2 ? 0x9a50ff : 0xe0c0ff, speed: 340, up: 0.4, life: 1.1, gravity: 300, size: 5, drag: 0.3, alpha: 1 }));
    this.tg.position.z += 5; this.onFx?.('shriek');
  }
  updateShadow(dt, g, time) {
    if (!this.shadowSp) return;
    const m = g?.mission, on = m?.need === 'shadow' && !!m.shadow && !this.t.tilted;
    this.shadowBurst = Math.max(0, (this.shadowBurst ?? 0) - dt * 1.5);
    if (on) this.shadowAge = (this.shadowAge ?? 0) + dt;
    this.shadowK += ((on ? 1 : 0) - this.shadowK) * Math.min(1, dt * (on ? 1.5 : 4));
    const k = this.shadowK, s = (110 + 14 * Math.sin(time * 1.7)) * (1 + this.shadowBurst * 1.5) * (1 + 0.5 * Math.min(1, (this.shadowAge ?? 0) / 12));   // (it swells the longer it sits)
    this.shadowSp.scale.set(s, s * 0.9, 1); this.shadowRim.scale.set(s * 1.25, s * 1.15, 1);
    this.shadowSp.material.rotation = time * 0.3; this.shadowRim.material.rotation = -time * 0.2;
    this.shadowSp.material.opacity = k * 0.9; this.shadowRim.material.opacity = k * (0.35 + 0.15 * Math.sin(time * 3.1));
    this.shadowSp.visible = this.shadowRim.visible = k > 0.01;
    if (k > 0.3 && Math.random() < dt * 14) {
      const q = this.shadowSp.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 70, (Math.random() - 0.3) * 30, (Math.random() - 0.5) * 70));
      this.fx.emit(q, { n: 1, color: 0x6a30b0, speed: 14, up: 1, life: 1.4, gravity: -12, size: 8, grow: 10, drag: 0.6, alpha: 0.35 });
    }
  }
  pageFound(i) { if (this.pageTags[i]) this.pageTags[i].pop = 1; if (i < 8) this.wakeFx(i); }
  missionStart() { this.bookSlam = 2.2; this.plasmaU.flash.value = 1; }
  overload() { this.blackout = 1.0; }
}

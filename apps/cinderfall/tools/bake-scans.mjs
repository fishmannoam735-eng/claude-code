// The heavy half of tools/bake-scans.py: takes scanned models from ~100 000
// triangles down to a few hundred, and works out normal maps that give the
// light meshes the look of the heavy ones. Run by bake-scans.py.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier as S } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const [work, out] = process.argv.slice(2);
const { atlas, items } = JSON.parse(readFileSync(work + '/plan.json', 'utf8'));
await S.ready;

const KIND = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function load(folder, asset, want) {
  const g = JSON.parse(readFileSync(`${folder}/${asset}/${asset}.gltf`, 'utf8'));
  const bins = g.buffers.map((b) => readFileSync(`${folder}/${asset}/${b.uri}`));
  const read = (i) => {
    const a = g.accessors[i];
    const v = g.bufferViews[a.bufferView];
    const T = KIND[a.componentType];
    const n = SIZE[a.type];
    const bin = bins[v.buffer];
    const from = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const step = v.byteStride ?? n * T.BYTES_PER_ELEMENT;
    const o = new T(a.count * n);
    for (let k = 0; k < a.count; k++) o.set(new T(bin.buffer.slice(from + k * step, from + k * step + n * T.BYTES_PER_ELEMENT)), k * n);
    return o;
  };
  const pos = [], nor = [], uv = [], idx = [];
  for (const node of g.nodes) {
    if (node.mesh === undefined || !want.some((w) => node.name === w || w === '*')) continue;
    const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
    const t = node.translation ?? [0, 0, 0];
    const s = node.scale ?? [1, 1, 1];
    const turn = (x, y, z) => {
      const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
      return [ix * qw - iw * qx - iy * qz + iz * qy, iy * qw - iw * qy - iz * qx + ix * qz, iz * qw - iw * qz - ix * qy + iy * qx];
    };
    for (const p of g.meshes[node.mesh].primitives) {
      const base = pos.length / 3;
      const P = read(p.attributes.POSITION), N = read(p.attributes.NORMAL), U = read(p.attributes.TEXCOORD_0);
      for (let i = 0; i < P.length; i += 3) {
        const a = turn(P[i] * s[0], P[i + 1] * s[1], P[i + 2] * s[2]);
        pos.push(a[0] + t[0], a[1] + t[1], a[2] + t[2]);
        nor.push(...turn(N[i], N[i + 1], N[i + 2]));
      }
      for (const u of U) uv.push(u);
      for (const i of read(p.indices)) idx.push(base + i);
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint32Array(idx) };
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Visit every texel of every triangle in the picture: fn(texel, normal there, d(position)/du and /dv). */
function paint(m, size, fn) {
  const keep = m.uv0 ? (i) => [m.uv0[i * 2], m.uv0[i * 2 + 1], m.dep[i]] : () => null;
  const { pos, nor, uv, idx } = m;
  const at = (A, i, n) => Array.from(A.subarray(i * n, i * n + n));
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    const U = v.map((i) => at(uv, i, 2).map((x) => x * size - 0.5));
    const area = (U[1][0] - U[0][0]) * (U[2][1] - U[0][1]) - (U[2][0] - U[0][0]) * (U[1][1] - U[0][1]);
    if (Math.abs(area) < 1e-9) continue;
    const N = v.map((i) => at(nor, i, 3));
    const P = v.map((i) => at(pos, i, 3));
    const e1 = P[1].map((x, k) => x - P[0][k]), e2 = P[2].map((x, k) => x - P[0][k]);
    const u1 = U[1][0] - U[0][0], v1 = U[1][1] - U[0][1], u2 = U[2][0] - U[0][0], v2 = U[2][1] - U[0][1];
    const face = unit(cross(e1, e2));
    if (m.axis !== undefined && face[m.axis % 3] * (m.axis < 3 ? 1 : -1) < 0.02) continue;
    const K = v.map(keep);
    // The same frame three.js works out in its shader: how u and v grow across the face.
    const a = cross(e2, face), b = cross(face, e1);
    const T0 = a.map((x, k) => x * u1 + b[k] * u2), B0 = a.map((x, k) => x * v1 + b[k] * v2);
    const k = 1 / Math.sqrt(Math.max(dot(T0, T0), dot(B0, B0)) || 1);
    const T = T0.map((x) => x * k), B = B0.map((x) => x * k);
    const pad = 0.6;
    const x0 = Math.max(0, Math.floor(Math.min(U[0][0], U[1][0], U[2][0]) - pad)), x1 = Math.min(size - 1, Math.ceil(Math.max(U[0][0], U[1][0], U[2][0]) + pad));
    const y0 = Math.max(0, Math.floor(Math.min(U[0][1], U[1][1], U[2][1]) - pad)), y1 = Math.min(size - 1, Math.ceil(Math.max(U[0][1], U[1][1], U[2][1]) + pad));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const w1 = ((x - U[0][0]) * v2 - u2 * (y - U[0][1])) / area;
        const w2 = (u1 * (y - U[0][1]) - (x - U[0][0]) * v1) / area;
        const w0 = 1 - w1 - w2;
        if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
        fn(y * size + x, unit([0, 1, 2].map((c) => N[0][c] * w0 + N[1][c] * w1 + N[2][c] * w2)), T, B, K[0] && [0, 1, 2].map((c) => K[0][c] * w0 + K[1][c] * w1 + K[2][c] * w2));
      }
  }
}

function lighten(m, target) {
  const want = Math.min(m.idx.length, target * 3);
  const by = (flags) => S.simplifyWithAttributes(m.idx, m.pos, 3, m.nor, 3, [0.25, 0.25, 0.25], null, want, 1, flags)[0];
  // Made of many loose or torn pieces, a scan stops short of the target or
  // (with its small pieces dropped) vanishes: then the blunter way.
  let idx = by([]);
  let blunt = false;
  if (idx.length > want * 1.25) {
    const pruned = by(['Prune']);
    idx = pruned.length > want * 0.6 ? pruned : by(['Permissive']);
    if (idx.length > want * 1.25 || idx.length < want * 0.5) {
      idx = S.simplifySloppy(m.idx, m.pos, 3, null, want, 1)[0];
      blunt = true;
    }
  }
  const map = new Map();
  const o = { pos: [], nor: [], uv: [], idx: [] };
  for (const i of idx) {
    if (!map.has(i)) {
      map.set(i, map.size);
      o.pos.push(...m.pos.subarray(i * 3, i * 3 + 3));
      o.nor.push(...m.nor.subarray(i * 3, i * 3 + 3));
      o.uv.push(...m.uv.subarray(i * 2, i * 2 + 2));
    }
    o.idx.push(map.get(i));
  }
  return { blunt, pos: new Float32Array(o.pos), nor: new Float32Array(o.nor), uv: new Float32Array(o.uv), idx: new Uint32Array(o.idx) };
}

/** The same shape with its texture seams closed: one vertex a place, normals averaged. */
function weld(m) {
  const map = new Map();
  const pos = [], nor = [];
  const to = new Uint32Array(m.pos.length / 3);
  for (let i = 0; i < to.length; i++) {
    const key = [0, 1, 2].map((c) => Math.round(m.pos[i * 3 + c] * 1e4)).join();
    if (!map.has(key)) {
      map.set(key, pos.length / 3);
      pos.push(...m.pos.subarray(i * 3, i * 3 + 3));
      nor.push(0, 0, 0);
    }
    to[i] = map.get(key);
    for (let c = 0; c < 3; c++) nor[to[i] * 3 + c] += m.nor[i * 3 + c];
  }
  for (let i = 0; i < nor.length; i += 3) nor.splice(i, 3, ...unit(nor.slice(i, i + 3)));
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array((pos.length / 3) * 2), idx: m.idx.map((i) => to[i]) };
}

/** Six views of a shape, side by side in its picture: where a point lands in the view along `axis` (0..5). */
function sides(m) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  m.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  const f = (v, c) => 0.02 + (0.96 * (v - lo[c])) / (hi[c] - lo[c]);
  return (axis, p) => {
    const k = axis % 3;
    return [((axis % 3) + f(p[(k + 1) % 3], (k + 1) % 3)) / 3, ((axis < 3 ? 0 : 1) + f(p[(k + 2) % 3], (k + 2) % 3)) / 2];
  };
}
/** Cut into six by which way each triangle faces, and laid out by `at`. */
function unfold(m, at) {
  const o = { pos: [], nor: [], uv: [], idx: [] };
  const map = new Map();
  for (let t = 0; t < m.idx.length; t += 3) {
    const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    const P = v.map((i) => m.pos.subarray(i * 3, i * 3 + 3));
    const n = cross([0, 1, 2].map((c) => P[1][c] - P[0][c]), [0, 1, 2].map((c) => P[2][c] - P[0][c]));
    const k = [0, 1, 2].reduce((a, b) => (Math.abs(n[b]) > Math.abs(n[a]) ? b : a));
    const axis = n[k] > 0 ? k : k + 3;
    v.forEach((i, c) => {
      const key = i * 6 + axis;
      if (!map.has(key)) {
        map.set(key, map.size);
        o.pos.push(...P[c]);
        o.nor.push(...m.nor.subarray(i * 3, i * 3 + 3));
        o.uv.push(...at(axis, P[c]));
      }
      o.idx.push(map.get(key));
    });
  }
  return { pos: new Float32Array(o.pos), nor: new Float32Array(o.nor), uv: new Float32Array(o.uv), idx: new Uint32Array(o.idx) };
}

const chunks = [];
let length = 0;
const store = (arr) => {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const at = length;
  const pad = (4 - (b.length % 4)) % 4;
  chunks.push(b, Buffer.alloc(pad));
  length += b.length + pad;
  return at;
};
const meshes = {};
for (const it of items) {
  const { size } = it;
  const src = readFileSync(`${work}/${it.tile}.nor`); // RGB, tile sized
  const hiN = new Float32Array(size * size * 3);
  const done = new Uint8Array(size * size);
  const map = Buffer.alloc(size * size * 3);
  for (const part of it.parts) {
    const hi = load(it.folder, it.asset, part.nodes);
    // Centred, standing on the ground.
    const lo3 = [1e9, 1e9, 1e9], hi3 = [-1e9, -1e9, -1e9];
    for (let i = 0; i < hi.pos.length; i++) { lo3[i % 3] = Math.min(lo3[i % 3], hi.pos[i]); hi3[i % 3] = Math.max(hi3[i % 3], hi.pos[i]); }
    const mid = [(lo3[0] + hi3[0]) / 2, lo3[1], (lo3[2] + hi3[2]) / 2];
    for (let i = 0; i < hi.pos.length; i++) hi.pos[i] -= mid[i % 3];
    let light = hi;
    if (it.views) {
      // Its own texture is in too many scraps: photograph it from six sides.
      light = weld(hi);
      const at = sides(light);
      const col = readFileSync(`${work}/${it.tile}.col`);
      const colour = Buffer.alloc(size * size * 3);
      for (let axis = 0; axis < 6; axis++) {
        const depth = new Float32Array(size * size).fill(-1e9);
        const sign = axis < 3 ? 1 : -1;
        const count = hi.pos.length / 3;
        const uv = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) uv.set(at(axis, hi.pos.subarray(i * 3, i * 3 + 3)), i * 2);
        paint({ ...hi, uv, uv0: hi.uv, dep: hi.pos.filter((_, i) => i % 3 === axis % 3), axis }, size, (t, n, _T, _B, [u, v, d]) => {
          if (d * sign <= depth[t]) return;
          depth[t] = d * sign;
          const s = Math.min(size - 1, Math.max(0, Math.floor(v * size))) * size + Math.min(size - 1, Math.max(0, Math.floor(u * size)));
          for (let c = 0; c < 3; c++) colour[t * 3 + c] = Math.max(1, col[s * 3 + c]);
          hiN.set(n, t * 3);
          done[t] = 1;
        });
      }
      writeFileSync(`${work}/${it.tile}.colout`, colour);
      part.at = at;
    } else paint(hi, size, (t, n, T, B) => {
      const x = src[t * 3] / 127.5 - 1, y = -(src[t * 3 + 1] / 127.5 - 1), z = src[t * 3 + 2] / 127.5 - 1;
      const w = unit([0, 1, 2].map((c) => T[c] * x + B[c] * y + n[c] * z));
      hiN.set(w, t * 3);
      done[t] = 1;
    });
    const lods = part.tris.map((t) => { const l = lighten(light, t); return it.views ? unfold(l, part.at) : l; });
    // Cut bluntly, its texture no longer lies as it did: plain, then.
    if (!lods[0].blunt) paint(lods[0], size, (t, n, T, B) => {
      if (!done[t]) return;
      const w = [hiN[t * 3], hiN[t * 3 + 1], hiN[t * 3 + 2]];
      const c0 = cross(B, n), c1 = cross(n, T), c2 = cross(T, B);
      const det = dot(T, c0);
      if (Math.abs(det) < 1e-6) return;
      let r = [dot(c0, w) / det, dot(c1, w) / det, dot(c2, w) / det];
      r[2] = Math.max(r[2], 0.15);
      r = unit(r);
      map[t * 3] = Math.max(1, Math.round((r[0] + 1) * 127.5));
      map[t * 3 + 1] = Math.round((r[1] + 1) * 127.5);
      map[t * 3 + 2] = Math.round((r[2] + 1) * 127.5);
    });
    const reach = Math.max(...lods[0].pos.map(Math.abs));
    meshes[part.name] = {
      size: [hi3[0] - lo3[0], hi3[1] - lo3[1], hi3[2] - lo3[2]].map((v) => +v.toFixed(3)),
      reach,
      lods: lods.map((l) => {
        const n = l.pos.length / 3;
        const uv = new Uint16Array(n * 2);
        for (let i = 0; i < n; i++) {
          uv[i * 2] = Math.round(((it.x + l.uv[i * 2] * size) / atlas) * 65535);
          uv[i * 2 + 1] = Math.round(((it.y + l.uv[i * 2 + 1] * size) / atlas) * 65535);
        }
        return { n, tris: l.idx.length / 3, pos: store(Int16Array.from(l.pos, (v) => Math.round((v / reach) * 32767))), nor: store(Int8Array.from(l.nor, (v) => Math.round(v * 127))), uv: store(uv), idx: store(Uint16Array.from(l.idx)) };
      }),
    };
    console.log(part.name.padEnd(12), hi.idx.length / 3, '->', lods.map((l) => l.idx.length / 3).join(' / '), meshes[part.name].size.join(' x '));
  }
  writeFileSync(`${work}/${it.tile}.out`, map);
}
writeFileSync(out, JSON.stringify({ meshes, data: Buffer.concat(chunks).toString('base64') }));
console.log('mesh data', (length / 1024).toFixed(0), 'KB');

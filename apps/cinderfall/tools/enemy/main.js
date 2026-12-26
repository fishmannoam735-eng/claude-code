// Runs in a browser page, driven by convert-enemy.mjs: FBX needs a browser
// to decode its embedded textures, and the glTF exporter one to re-encode
// them smaller.
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const CLIPS = { idle: 'Idle', walk: 'Walk', run: 'Run', slash: 'Slash', attack: 'Attack', impact: 'Impact', death: 'Death', cut: 'Cut', combo: 'Combo', spin: 'Spin', leap: 'Leap', rouse: 'Rouse', back: 'Back', left: 'Left', right: 'Right', block: 'Block', kick: 'Kick', rise: 'Rise', dash: 'Dash', thrust: 'Thrust', quake: 'Quake', blocked: 'Blocked' };
/** Steps that go round and round: their travel is taken out and forgotten (the game moves him). */
const LOOPS = ['walk', 'run', 'back', 'left', 'right'];
const FPS = 30;

const loaded = (tex) =>
  new Promise((res) => {
    const img = tex?.image;
    if (!tex || (img && (img.complete || img.width))) return res();
    const t0 = performance.now();
    const poll = () => (tex.image && (tex.image.complete || tex.image.width)) || performance.now() - t0 > 20000 ? res() : setTimeout(poll, 50);
    poll();
  });

const b64 = (glb) => {
  const bytes = new Uint8Array(glb);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Their colours, brought into this world: `keep` of the colour, `tint` over it all. */
const GRADES = {
  soldier: { keep: 0.24, tint: [1, 0.93, 0.8] },
  // (His bare hands become gloves.)
  guard: { keep: 0.45, tint: [1, 0.95, 0.88], skin: [0.34, 0.25, 0.18] },
  boss: { keep: 0.5, tint: [1, 0.86, 0.76] },
};

const graded = (tex, g) => {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.drawImage(tex.image, 0, 0, 1024, 1024);
  const px = ctx.getImageData(0, 0, 1024, 1024);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
    const l = r * 0.3 + gr * 0.59 + b * 0.11;
    const flesh = g.skin ? Math.min(1, Math.max(0, (r - b - 45) / 30)) * Math.min(1, Math.max(0, (r - 130) / 40)) : 0;
    [r, gr, b].forEach((v, k) => {
      const t = (l + (v - l) * g.keep) * g.tint[k];
      d[i + k] = flesh ? t + (l * g.skin[k] - t) * flesh : t;
    });
  }
  ctx.putImageData(px, 0, 0);
  const out = tex.clone();
  out.image = c;
  return out;
};

/** A body with no clips of its own (the game fits the Paladin's to it). */
window.convertBody = async (name) => {
  const log = [];
  const model = await new FBXLoader().loadAsync('/fbx/body.fbx');
  model.animations = [];
  const meshes = [];
  model.traverse((o) => o.isSkinnedMesh && meshes.push(o));
  for (const o of meshes) {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) for (const k of ['map', 'normalMap']) await loaded(m[k]);
    const plain = mats.map((m) => {
      const n = new THREE.MeshStandardMaterial({ name: m.name, map: m.map && GRADES[name] ? graded(m.map, GRADES[name]) : m.map, normalMap: m.normalMap });
      if (n.map) n.map.userData.mimeType = 'image/jpeg';
      if (n.normalMap) n.normalMap.userData.mimeType = 'image/jpeg';
      return n;
    });
    let g = o.geometry;
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(a)) g.deleteAttribute(a);
    // One run of triangles for each material, however many the file has.
    const runs = mats.map(() => []);
    const count = g.attributes.position.count;
    for (const r of g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }]) for (let i = r.start; i < Math.min(count, r.start + r.count); i++) runs[r.materialIndex].push(i);
    g.clearGroups();
    g.setIndex(runs.flat());
    g = g.toNonIndexed();
    g = mergeVertices(g, 1e-3);
    let at = 0;
    runs.forEach((r, i) => {
      if (r.length) g.addGroup(at, r.length, i);
      at += r.length;
    });
    o.geometry = g;
    o.material = plain.length > 1 ? plain : plain[0];
    log.push(`mesh ${o.name}: ${g.index.count / 3} triangles, ${g.attributes.position.count} vertices, ${o.skeleton.bones.length} bones, ${plain.length} materials`);
  }
  model.scale.setScalar(0.01);
  const glb = await new GLTFExporter().parseAsync(model, { binary: true, maxTextureSize: 1024, onlyVisible: false });
  return { log, glb: b64(glb) };
};

window.convert = async () => {
  const log = [];
  const L = new FBXLoader();
  const model = await L.loadAsync('/fbx/T-Pose.fbx');
  const mats = new Set();
  model.traverse((o) => {
    if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
  });
  for (const m of mats) for (const k of ['map', 'normalMap', 'specularMap', 'emissiveMap']) await loaded(m[k]);
  for (const m of mats) {
    log.push(`material ${m.name}: ` + ['map', 'normalMap', 'specularMap', 'emissiveMap'].filter((k) => m[k]).map((k) => `${k} ${m[k].image?.width}x${m[k].image?.height}`).join(', '));
    // The game lights him itself; a specular map does not survive glTF.
    m.specularMap = null;
    if (m.map) m.map.userData.mimeType = 'image/jpeg';
    if (m.normalMap) m.normalMap.userData.mimeType = 'image/jpeg';
  }
  // FBX gives every triangle its own corners: share the ones that match.
  model.traverse((o) => {
    if (o.isSkinnedMesh) {
      const before = o.geometry.attributes.position.count;
      o.geometry = mergeVertices(o.geometry, 1e-4);
      log.push(`mesh ${o.name}: ${before} corners to ${o.geometry.attributes.position.count} vertices`);
    }
  });
  model.traverse((o) => {
    if (o.isSkinnedMesh) log.push(`mesh ${o.name}: ${o.geometry.attributes.position.count} vertices, ${o.skeleton.bones.length} bones`);
  });

  // The clips: travel forward (Attack lunges, Death stumbles back) taken
  // out of the hips and kept apart, so the game moves the enemy by it.
  const animations = [];
  const travel = {};
  for (const [name, file] of Object.entries(CLIPS)) {
    const clip = (await L.loadAsync(`/fbx/Sword_And_Shield_${file}.fbx`)).animations[0];
    clip.name = name;
    clip.tracks = clip.tracks.filter((t) => t.name.endsWith('.quaternion') || /Hips\.position$/.test(t.name));
    const hp = clip.tracks.find((t) => /Hips\.position$/.test(t.name));
    const v = hp.values;
    const n = v.length / 3;
    const dz = v[(n - 1) * 3 + 2] - v[2];
    const dx0 = v[(n - 1) * 3] - v[0];
    if (Math.hypot(dx0, dz) > 20) {
      // Sampled at FPS (metres), then subtracted from the hips.
      const at = (t) => {
        const times = hp.times;
        let i = 0;
        while (i < times.length - 2 && times[i + 1] < t) i++;
        const u = Math.min(1, Math.max(0, (t - times[i]) / (times[i + 1] - times[i] || 1)));
        return [v[i * 3] + (v[i * 3 + 3] - v[i * 3]) * u - v[0], v[i * 3 + 2] + (v[i * 3 + 5] - v[i * 3 + 2]) * u - v[2]];
      };
      const frames = Math.round(clip.duration * FPS) + 1;
      const xz = [];
      for (let f = 0; f < frames; f++) xz.push(...at(f / FPS).map((c) => Math.round(c) / 100));
      if (!LOOPS.includes(name)) travel[name] = { fps: FPS, xz };
      for (let i = 0; i < n; i++) {
        // (A steady pace out of the loops, so the sway of the steps stays.)
        const k = hp.times[i] / clip.duration;
        const [dx, dz2] = LOOPS.includes(name) ? [dx0 * k, dz * k] : at(hp.times[i]);
        v[i * 3] -= dx;
        v[i * 3 + 2] -= dz2;
      }
      log.push(`${name}: travel ${(dz / 100).toFixed(2)} m taken out of the clip`);
    }
    clip.optimize();
    animations.push(clip);
    log.push(`${name}: ${clip.duration.toFixed(2)} s, ${clip.tracks.length} tracks`);
  }

  model.scale.setScalar(0.01); // centimetres to metres
  model.userData.travel = travel;
  const glb = await new GLTFExporter().parseAsync(model, { binary: true, animations, maxTextureSize: 1024, onlyVisible: false });
  return { log, glb: b64(glb) };
};
window.ready = true;

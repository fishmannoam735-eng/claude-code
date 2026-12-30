import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Things smaller than this (metres, from the middle out) are kept apart from larger ones, to be left out sooner. */
const SMALL = 0.8;
interface Batch {
  mesh: THREE.Mesh;
  ball: THREE.Sphere;
  /** The largest single thing in it. */
  size: number;
  casts: boolean;
}
const batches: Batch[] = [];
const scaleOf = new THREE.Vector3();
const radius = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g.boundingSphere!.radius * Math.max(...scaleOf.setFromMatrixScale(m).toArray());
};
function note(mesh: THREE.Mesh, size: number) {
  mesh.updateMatrixWorld(true);
  const own = (mesh as THREE.InstancedMesh).boundingSphere ?? mesh.geometry.boundingSphere;
  if (own) batches.push({ mesh, ball: own.clone().applyMatrix4(mesh.matrixWorld), size, casts: mesh.castShadow });
}

/**
 * Leave out what would be no more than `least` page pixels across where it
 * stands: hundreds of far stones cost much and cannot be made out.
 */
export function leaveOutSpecks(camera: THREE.PerspectiveCamera, height: number, least: number) {
  const reach = height / Math.tan((camera.fov * Math.PI) / 360) / least;
  for (const { mesh, ball, size } of batches) mesh.visible = ball.center.distanceTo(camera.position) - ball.radius < size * reach;
}

/**
 * Only what can throw a shadow into the square that has shadows needs drawing
 * for them. The sun looks along the whole valley, and everything far off
 * towards it used to be drawn a second time for nothing.
 * `length`: how long a shadow is for each metre of height.
 */
export function castNear(at: THREE.Vector3, half: number, length: number, on: boolean) {
  for (const { mesh, ball, size, casts } of batches) {
    if (casts) mesh.castShadow = on && castsInto(at, half, length, ball.center, ball.radius, size * 2);
  }
}
export function castsInto(at: THREE.Vector3, half: number, length: number, p: THREE.Vector3, round: number, height: number) {
  // (Half as much again for ground that falls away.)
  return Math.hypot(p.x - at.x, p.z - at.z) - round < half * Math.SQRT2 + height * length * 1.5;
}

/**
 * Merge the plain (non-instanced) meshes under `root` into one mesh per
 * material per 45 m square of the world. Hundreds of stones, walls and
 * gravestones become a few dozen draw calls (each drawn twice with shadows),
 * while squares off screen are still skipped.
 */
export function mergeStatic(root: THREE.Object3D, cell = 45) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, { mat: THREE.Material; list: THREE.Mesh[]; size: number }>();
  const centre = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(m.material) || !m.visible) return;
    m.getWorldPosition(centre);
    const key = `${Math.floor(centre.x / cell)},${Math.floor(centre.z / cell)},${(m.material as THREE.Material).uuid},${m.castShadow},${m.receiveShadow},${radius(m.geometry, m.matrixWorld) < SMALL}`;
    if (!buckets.has(key)) buckets.set(key, { mat: m.material as THREE.Material, list: [], size: 0 });
    const b = buckets.get(key)!;
    b.list.push(m);
    b.size = Math.max(b.size, radius(m.geometry, m.matrixWorld));
  });
  for (const { mat, list, size } of buckets.values()) {
    if (list.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of list) {
      // (Points shared by several triangles stay shared: they are worked out once.)
      const g = m.geometry.clone();
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      // Keep only what every piece has, so they can be joined.
      for (const name of Object.keys(g.attributes)) if (!(['position', 'normal', 'uv'].includes(name) || (name === 'color' && (mat as THREE.MeshStandardMaterial).vertexColors))) g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.morphAttributes = {};
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const one = new THREE.Mesh(merged, mat);
    one.castShadow = list[0].castShadow;
    one.receiveShadow = list[0].receiveShadow;
    root.add(one);
    merged.computeBoundingSphere();
    note(one, size);
    for (const m of list) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
  }
  // Drop groups left empty.
  for (const c of [...root.children]) if ((c as THREE.Group).isGroup && c.children.length === 0) root.remove(c);
}

/**
 * Split every instanced mesh under `root` into one batch per square of the
 * world. One batch spanning the whole map is always drawn, every tree in the
 * world, every frame, and again for shadows; per-square batches let the
 * camera and the shadow light skip what they cannot see.
 */
export function chunkInstances(root: THREE.Object3D, cell = 70) {
  root.updateMatrixWorld(true);
  const list: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) list.push(o as THREE.InstancedMesh);
  });
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  for (const inst of list) {
    // (A few light things are not worth more batches.)
    const g = inst.geometry;
    if ((inst.material as THREE.ShaderMaterial).isShaderMaterial) continue;
    if (inst.count < 3 || (inst.count * (g.index?.count ?? g.attributes.position.count)) / 3 < 9000) continue;
    const buckets = new Map<string, number[]>();
    const sizes = new Map<string, number>();
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, m);
      m.premultiply(inst.matrixWorld);
      p.setFromMatrixPosition(m);
      const r = radius(g, m);
      // Grass gets small patches: it is hidden by distance patch by patch.
      const size = inst.name === 'grass' ? 32 : cell;
      const key = `${Math.floor(p.x / size)},${Math.floor(p.z / size)},${inst.name !== 'grass' && r < SMALL}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(i);
      sizes.set(key, Math.max(sizes.get(key) ?? 0, r));
    }
    if (buckets.size < 2) continue;
    const parent = inst.parent!;
    for (const [key, ids] of buckets) {
      const part = new THREE.InstancedMesh(inst.geometry, inst.material, ids.length);
      part.position.copy(inst.position);
      part.quaternion.copy(inst.quaternion);
      part.scale.copy(inst.scale);
      part.castShadow = inst.castShadow;
      part.receiveShadow = inst.receiveShadow;
      part.name = inst.name;
      ids.forEach((id, k) => {
        inst.getMatrixAt(id, m);
        part.setMatrixAt(k, m);
        if (inst.instanceColor) {
          inst.getColorAt(id, c);
          part.setColorAt(k, c);
        }
      });
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
      part.computeBoundingSphere();
      parent.add(part);
      // (Grass has a distance of its own.)
      if (inst.name !== 'grass') note(part, sizes.get(key)!);
    }
    parent.remove(inst);
    inst.dispose();
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merge the plain (non-instanced) meshes under `root` into one mesh per
 * material per 60 m square of the world. Hundreds of stones, walls and
 * gravestones become a few dozen draw calls (each drawn twice with shadows),
 * while squares off screen are still skipped.
 */
export function mergeStatic(root: THREE.Object3D, cell = 60) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, { mat: THREE.Material; list: THREE.Mesh[] }>();
  const centre = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(m.material) || !m.visible) return;
    m.getWorldPosition(centre);
    const key = `${Math.floor(centre.x / cell)},${Math.floor(centre.z / cell)},${(m.material as THREE.Material).uuid},${m.castShadow},${m.receiveShadow}`;
    if (!buckets.has(key)) buckets.set(key, { mat: m.material as THREE.Material, list: [] });
    buckets.get(key)!.list.push(m);
  });
  for (const { mat, list } of buckets.values()) {
    if (list.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of list) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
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
    if (inst.count < 3 || (inst.count * (g.index?.count ?? g.attributes.position.count)) / 3 < 9000) continue;
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, m);
      p.setFromMatrixPosition(m).applyMatrix4(inst.matrixWorld);
      // Grass gets small patches: it is hidden by distance patch by patch.
      const size = inst.name === 'grass' ? 32 : cell;
      const key = `${Math.floor(p.x / size)},${Math.floor(p.z / size)}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(i);
    }
    if (buckets.size < 2) continue;
    const parent = inst.parent!;
    for (const ids of buckets.values()) {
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
    }
    parent.remove(inst);
    inst.dispose();
  }
}

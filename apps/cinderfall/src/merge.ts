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
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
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

import * as THREE from 'three';
import { Noise2D, clamp, smoothstep, lerp } from './noise';
import { groundMaps } from './textures';
import type { QualitySettings } from './quality';
import { roadAt } from './route';

// The land: a stone ledge where you start, a ravine in front of it running
// left to right (the broken bridges cross it), rolling ash fields beyond, and
// mountains around the edge that close the world off.

export const WORLD_SIZE = 720;
export const WORLD_HALF = WORLD_SIZE / 2;
/** Players can walk to here; past it the mountains rise. */
export const WALK_LIMIT = 250;

const big = new Noise2D(101);
const mid = new Noise2D(102);
const fine = new Noise2D(103);

/** Centre line of the ravine (z as a function of x). */
export function ravineZ(x: number): number {
  return -38 + Math.sin(x * 0.012) * 14 + big.noise(x * 0.004, 3.3) * 10;
}

/** The start ledge: a flat paved terrace around the origin. */
export const START = new THREE.Vector3(0, 0, 0);
const LEDGE_HEIGHT = 6;

export function heightAt(x: number, z: number): number {
  // Rolling ground.
  let h = big.fbm(x * 0.0045, z * 0.0045, 4) * 14;
  h += mid.fbm(x * 0.02, z * 0.02, 3) * 2.2;
  h += fine.noise(x * 0.15, z * 0.15) * 0.18;

  // Ravine: a steep-sided valley, walkable at its edges but dropping 20 m.
  const dz = z - ravineZ(x);
  const w = 26 + big.noise(x * 0.01, 9.1) * 6;
  const rav = 1 - smoothstep(w * 0.35, w, Math.abs(dz));
  const ridges = mid.ridged(x * 0.03, z * 0.03, 3) * 4;
  h -= rav * (20 + ridges);

  // The start ledge: a raised, mostly flat terrace looking across the ravine.
  const ld = Math.hypot(x * 0.8, (z - 4) * 1.1);
  const ledge = 1 - smoothstep(18, 34, ld);
  h = lerp(h, LEDGE_HEIGHT + fine.noise(x * 0.3, z * 0.3) * 0.05, ledge);

  // The road: level across, with banks either side that sink back into the
  // land around it.
  const road = roadAt(x, z);
  if (road.d < 28) {
    const floor = road.y + mid.noise(x * 0.12, z * 0.12) * 0.16 + fine.noise(x * 0.3, z * 0.3) * 0.05;
    const top = Math.max(h, road.y + road.bank * (0.85 + mid.noise(x * 0.09, z * 0.09) * 0.4));
    const near = lerp(floor, top, smoothstep(0.1, 3.6, road.d));
    h = lerp(near, h, smoothstep(9, 28, road.d));
  }

  // Mountains at the edge of the world.
  const r = Math.max(Math.abs(x), Math.abs(z));
  const edge = smoothstep(WALK_LIMIT - 10, WORLD_HALF - 20, r);
  // Lower towards the sun (north), so the horizon stays open as in the art.
  const north = smoothstep(0, -WALK_LIMIT, z) * smoothstep(WALK_LIMIT * 1.1, 0, Math.abs(x));
  h += edge * edge * (18 + big.ridged(x * 0.008, z * 0.008, 4) * 42) * (1 - north * 0.75);

  return h;
}

export function normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.6;
  const hx = heightAt(x + e, z) - heightAt(x - e, z);
  const hz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

/** How much the ground at (x, z) is ash (1) versus darker mud (0); for scattering. */
export function ashiness(x: number, z: number): number {
  return clamp(mid.fbm(x * 0.01 + 40, z * 0.01, 3) * 0.5 + 0.5, 0, 1);
}

/** The part of the world the level is in: the ground's mesh is finer there. */
const FINE = { x: [-112, 24], z: [-134, 28] } as const;
/** From 0..1 across the mesh to metres, over half its lines within `range`. */
function spread(u: number, [a, b]: readonly [number, number]) {
  const share = 0.56;
  const left = ((a + WORLD_HALF) / (WORLD_SIZE - (b - a))) * (1 - share);
  if (u < left) return -WORLD_HALF + (u / left) * (a + WORLD_HALF);
  if (u < left + share) return a + ((u - left) / share) * (b - a);
  return b + ((u - left - share) / (1 - left - share)) * (WORLD_HALF - b);
}

export function buildTerrain(q: QualitySettings): THREE.Mesh {
  const seg = q.terrainSegments;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = spread(pos.getX(i) / WORLD_SIZE + 0.5, FINE.x);
    const z = spread(pos.getZ(i) / WORLD_SIZE + 0.5, FINE.z);
    const y = heightAt(x, z);
    pos.setXYZ(i, x, y, z);
    uv.setXY(i, x / WORLD_SIZE + 0.5, 0.5 - z / WORLD_SIZE);
    // Macro colour: cliffs darker, valley floor sooty, high ground paler ash.
    normalAt(x, z, n);
    const slope = 1 - n.y;
    const a = ashiness(x, z);
    let r = 0.95 + a * 0.25;
    let g = 0.92 + a * 0.22;
    let b = 0.9 + a * 0.2;
    const cliff = smoothstep(0.18, 0.45, slope);
    r = lerp(r, 0.62, cliff);
    g = lerp(g, 0.6, cliff);
    b = lerp(b, 0.6, cliff);
    const low = smoothstep(-2, -14, y);
    r = lerp(r, 0.55, low);
    g = lerp(g, 0.5, low);
    b = lerp(b, 0.48, low);
    const mountain = smoothstep(20, 80, y);
    r = lerp(r, 0.7, mountain);
    g = lerp(g, 0.7, mountain);
    b = lerp(b, 0.74, mountain);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const maps = groundMaps(q.textureSize);
  const tile = 9; // metres per texture repeat
  for (const t of [maps.map, maps.normalMap, maps.roughnessMap]) t.repeat.set(WORLD_SIZE / tile, WORLD_SIZE / tile);

  const mat = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    vertexColors: true,
    roughness: 1,
    metalness: 0,
  });
  // Break up visible tiling: blend the texture with itself at a second scale.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
      #ifdef USE_MAP
        vec4 tA = texture2D(map, vMapUv);
        vec4 tB = texture2D(map, vMapUv * 0.27 + vec2(0.37, 0.11));
        float k = clamp(dot(tB.rgb, vec3(0.333)) * 1.8 - 0.25, 0.0, 1.0);
        vec4 sampledDiffuseColor = mix(tA, tB, 0.45 * k);
        diffuseColor *= sampledDiffuseColor;
      #endif
      `,
    );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

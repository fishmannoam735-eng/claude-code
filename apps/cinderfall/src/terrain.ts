import * as THREE from 'three';
import { Noise2D, clamp, smoothstep, lerp } from './noise';
import { photos } from './photos';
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

/** The ground is drawn in this many squares each way (divides every tier's terrainSegments). */
const SQUARES = 8;

export function buildTerrain(q: QualitySettings): THREE.Group {
  const seg = q.terrainSegments;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  /** How much of the road's crushed stone lies here, and how much bare rock. */
  const layers = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = spread(pos.getX(i) / WORLD_SIZE + 0.5, FINE.x);
    const z = spread(pos.getZ(i) / WORLD_SIZE + 0.5, FINE.z);
    const y = heightAt(x, z);
    pos.setXYZ(i, x, y, z);
    uv.setXY(i, x / WORLD_SIZE + 0.5, 0.5 - z / WORLD_SIZE);
  }
  geo.computeVertexNormals();
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Macro colour: cliffs darker, valley floor sooty, high ground paler ash.
    const slope = 1 - nor.getY(i);
    const a = ashiness(x, z);
    let r = 0.95 + a * 0.25;
    let g = 0.92 + a * 0.22;
    let b = 0.9 + a * 0.2;
    const cliff = smoothstep(0.18, 0.45, slope);
    r = lerp(r, 0.62, cliff);
    g = lerp(g, 0.6, cliff);
    b = lerp(b, 0.6, cliff);
    const road = roadAt(x, z).d;
    layers[i * 2] = (1 - smoothstep(1.2, 4.2, road + mid.noise(x * 0.35, z * 0.35) * 1.3)) * 0.95;
    layers[i * 2 + 1] = smoothstep(0.1, 0.34, slope + fine.noise(x * 0.4, z * 0.4) * 0.05);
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
  geo.setAttribute('layers', new THREE.BufferAttribute(layers, 2));

  // Three scanned surfaces, mixed by their heights so that stones stand out
  // of the ash: ash everywhere, crushed stone on the road, and rock, laid on
  // from the sides, wherever it is steep.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const { ash, path, rock } = photos;
  const maps = { ashC: ash.c, ashN: ash.n, ashO: ash.o, pathC: path.c, pathN: path.n, pathO: path.o, rockC: rock.c, rockN: rock.n };
  mat.onBeforeCompile = (shader) => {
    for (const [name, t] of Object.entries(maps)) shader.uniforms[name] = { value: t };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 layers;\nvarying vec2 vLayers;\nvarying vec3 vAt;\nvarying vec3 vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLayers = layers; vAt = position; vUp = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${Object.keys(maps).map((n) => `uniform sampler2D ${n};`).join('\n')}
        varying vec2 vLayers;
        varying vec3 vAt;
        varying vec3 vUp;
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec3 gUp = normalize(vUp);
        vec2 gFlat = vec2(vAt.x, -vAt.z);
        vec2 uvA = gFlat / 3.4;
        vec2 uvP = gFlat / 2.6;
        float gDist = length(vViewPosition);
        // Each surface is looked up only where it shows: the ground fills half
        // the picture, and this is most of what it costs. The heights count for
        // less where one of the two is nearly alone, so that nothing jumps.
        float gRoad = vLayers.x;
        bool hasA = gRoad < 0.9;
        bool hasP = gRoad > 0.02;
        bool hasN = gDist < 70.0;
        float gRough = 1.0 - smoothstep(45.0, 70.0, gDist);
        vec3 oA = vec3(1.0, 1.0, 0.5);
        vec3 oP = oA;
        vec3 cA = vec3(0.0);
        vec3 cP = cA;
        vec3 nA = vec3(0.5, 0.5, 1.0);
        vec3 nP = nA;
        if (hasA) {
          oA = texture2D(ashO, uvA).rgb;
          // A second, larger laying of the ash breaks up its repeat, more so far off.
          cA = mix(texture2D(ashC, uvA).rgb, texture2D(ashC, uvA * 0.23 + 0.37).rgb, 0.3 + 0.45 * smoothstep(6.0, 60.0, gDist));
          if (hasN) nA = texture2D(ashN, uvA).xyz;
        }
        if (hasP) {
          oP = texture2D(pathO, uvP).rgb;
          cP = texture2D(pathC, uvP).rgb;
          if (hasN) nP = texture2D(pathN, uvP).xyz;
        }
        float wP = smoothstep(0.35, 0.65, gRoad + (oP.b - oA.b) * 0.45 * smoothstep(0.02, 0.2, gRoad) * (1.0 - smoothstep(0.75, 0.9, gRoad)));
        vec3 gC = mix(cA, cP, wP);
        vec3 gO = mix(oA, oP, wP);
        vec3 nT = mix(nA, nP, wP) * 2.0 - 1.0;
        nT.xy *= 1.5 * gRough;
        vec3 gN = vec3(gUp.x + nT.x, gUp.y, gUp.z - nT.y);
        // Rock, from the side it faces.
        float wR = smoothstep(0.3, 0.7, vLayers.y + (0.5 - gO.b) * 0.5);
        if (wR > 0.0) {
          vec2 side = pow(abs(gUp.xz), vec2(3.0));
          float sx = side.x / max(side.x + side.y, 1e-5);
          vec2 uvX = vAt.zy / 4.0;
          vec2 uvZ = vAt.xy / 4.0;
          vec3 nX = texture2D(rockN, uvX).xyz * 2.0 - 1.0;
          vec3 nZ = texture2D(rockN, uvZ).xyz * 2.0 - 1.0;
          vec3 cR = mix(texture2D(rockC, uvZ).rgb, texture2D(rockC, uvX).rgb, sx);
          vec3 nR = gUp + mix(vec3(nZ.x, nZ.y, 0.0), vec3(0.0, nX.y, nX.x), sx) * 1.6;
          gC = mix(gC, cR, wR);
          gN = mix(gN, nR, wR);
          gO.rg = mix(gO.rg, vec2(1.0, 0.85), wR);
        }
        diffuseColor.rgb *= gC;
        `,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gO.g, 0.35, 1.0);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);')
      .replace(
        '#include <aomap_fragment>',
        'reflectedLight.indirectDiffuse *= gO.r;\nreflectedLight.indirectSpecular *= gO.r * gO.r;\nreflectedLight.directDiffuse *= mix(0.7, 1.0, gO.r);',
      );
  };

  // In squares that share the same points, so that the ground behind him, or
  // hidden off to the side, is not drawn at all.
  const root = new THREE.Group();
  const side = seg / SQUARES;
  const all = geo.index!.array;
  const p = new THREE.Vector3();
  for (let j = 0; j < SQUARES; j++) {
    for (let i = 0; i < SQUARES; i++) {
      const index = new Uint32Array(side * side * 6);
      const box = new THREE.Box3();
      for (let row = 0; row < side; row++) {
        const from = ((j * side + row) * seg + i * side) * 6;
        index.set(all.subarray(from, from + side * 6), row * side * 6);
      }
      for (const k of index) box.expandByPoint(p.fromBufferAttribute(pos, k));
      const part = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(geo.attributes)) part.setAttribute(name, a);
      part.setIndex(new THREE.BufferAttribute(index, 1));
      part.boundingBox = box;
      part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(part, mat);
      mesh.receiveShadow = true;
      mesh.name = 'terrain';
      // After what stands on it: it is the dearest to draw, and much of it is covered.
      mesh.renderOrder = 1;
      root.add(mesh);
    }
  }
  return root;
}

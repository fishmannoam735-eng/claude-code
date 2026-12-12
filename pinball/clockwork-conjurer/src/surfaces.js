// Stage 4 realism: photographic material surfaces (Gemini material photos, art/process4.py)
// wrapped onto any shape by triplanar mapping in the object's own space, so the texture
// sticks to moving parts and needs no UVs. Small surface bumps are read from the photo's
// brightness (screen-space derivative bump), and gloss varies with it (worn = shinier).
import * as THREE from 'three';
import brassUrl from './assets/mat-brass.webp';
import copperUrl from './assets/mat-copper.webp';
import walnutUrl from './assets/mat-walnut.webp';
import ironUrl from './assets/mat-iron.webp';
import leatherUrl from './assets/mat-leather.webp';
import envUrl from './assets/env-workshop.webp';
import slingArtUrl from './assets/sling-art.webp';
import slingGlowUrl from './assets/sling-glow.webp';

const loader = new THREE.TextureLoader();
function load(url, srgb = true, repeat = true) {
  const t = loader.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
export const MAT = {
  brass: () => load(brassUrl), copper: () => load(copperUrl), walnut: () => load(walnutUrl),
  iron: () => load(ironUrl), leather: () => load(leatherUrl),
};
export const slingArt = () => ({ map: load(slingArtUrl, true, false), glow: load(slingGlowUrl, true, false) });

// opts: scale = mm per tile; bump = bump strength; rough = [roughness at dark, at bright]
// (multiplies the material's roughness); tint = colour multiplier applied on top.
export function triplanar(mat, tex, { scale = 120, bump = 0.6, rough = [1.15, 0.85], tint = 1 } = {}) {
  // settings are uniforms, so every triplanar material of one kind shares a single shader
  const u = { triMap: { value: tex }, triK: { value: new THREE.Vector4(1 / scale, bump, tint * 1.6, 0) }, triR: { value: new THREE.Vector2(rough[0], rough[1]) } };
  mat.userData.tri = u;
  mat.customProgramCacheKey = () => 'triplanar';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriP; varying vec3 vTriN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriP = position; vTriN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D triMap; uniform vec4 triK; uniform vec2 triR; varying vec3 vTriP; varying vec3 vTriN;
vec3 triSample(out float h) {
  vec3 w = pow(abs(normalize(vTriN)), vec3(4.0)); w /= (w.x + w.y + w.z);
  vec3 p = vTriP * triK.x;
  vec3 c = texture2D(triMap, p.yz).rgb * w.x + texture2D(triMap, p.xz).rgb * w.y + texture2D(triMap, p.xy).rgb * w.z;
  h = dot(c, vec3(0.299, 0.587, 0.114));
  return c;
}
vec3 triBump(vec3 pos, vec3 n, float h) {
  vec3 sx = dFdx(pos), sy = dFdy(pos); vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1); vec2 dh = vec2(dFdx(h), dFdy(h)) * triK.y;
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float triH; vec3 triC = triSample(triH);
diffuseColor.rgb *= triC * triK.z;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * mix(triR.x, triR.y, smoothstep(0.15, 0.7, triH)), 0.04, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = triBump(-vViewPosition, normal, triH);`);
  };
  mat.needsUpdate = true;
  return mat;
}

// The workshop panorama as the scene's reflection environment (metal, chrome ball, glass).
export function workshopEnvironment(renderer, done) {
  loader.load(envUrl, (t) => {
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(t).texture;
    t.dispose(); pm.dispose();
    done(env);
  });
}

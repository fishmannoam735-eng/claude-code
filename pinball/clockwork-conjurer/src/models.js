// Stage 4 hero models: image-to-3D (Hunyuan3D v3 on Higgsfield) from the Gemini pictures
// in art/stage4, shrunk with gltf-transform (simplified mesh, WebP textures, quantized vertices: no
// WebAssembly decoder needed).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import dragonUrl from './assets/models/c1-dragon.glb';
import grimoireUrl from './assets/models/c2-grimoire.glb';
import reactorUrl from './assets/models/c3-reactor.glb';
import coilUrl from './assets/models/c4-coil.glb';
import boilerUrl from './assets/models/c5-boiler.glb';
import orreryUrl from './assets/models/c6-orrery.glb';

const URLS = { dragon: dragonUrl, grimoire: grimoireUrl, reactor: reactorUrl, coil: coilUrl, boiler: boilerUrl, orrery: orreryUrl };
const loader = new GLTFLoader();
// Desktop Chrome and Firefox would read the embedded textures with fetch(); an <img> works the same
// everywhere (as on iPhone Safari), so every browser takes that path.
loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'textures-as-img' }; });

// The artifact page may not fetch data: addresses (its connect-src), so the embedded GLB is
// decoded here and parsed directly instead of going through the loader's fetch.
function bytes(url) {
  const bin = atob(url.slice(url.indexOf(',') + 1)), a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a.buffer;
}

// Loads a model and returns a factory: fit({ width | height | length }) → a new group whose
// footprint is centred on the origin with its base at y = 0, scaled to the asked size (mm).
export function loadModel(name, envIntensity = 1) {
  return new Promise((resolve, reject) => loader.parse(bytes(URLS[name]), '', (g) => {
    const src = g.scene;
    src.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.userData.glb = true;
      const m = o.material; m.envMapIntensity = envIntensity; m.side = THREE.FrontSide;
      if (m.map) m.map.anisotropy = 8;
    });
    const box = new THREE.Box3().setFromObject(src), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    src.position.set(-c.x, -box.min.y, -c.z);
    const fit = ({ width, height, length } = {}) => {
      const s = width ? width / Math.max(size.x, size.z) : height ? height / size.y : length / size.x;
      const g2 = new THREE.Group(); const inner = new THREE.Group(); inner.add(src.clone()); inner.scale.setScalar(s); g2.add(inner);
      g2.userData.size = size.clone().multiplyScalar(s);
      return g2;
    };
    resolve(fit);
  }, reject));
}

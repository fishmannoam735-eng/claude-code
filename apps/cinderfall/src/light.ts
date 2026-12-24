import * as THREE from 'three';
import { SUN_DIR } from './sky';
import { heightAt, normalAt } from './terrain';
import { smokePuff } from './textures';

// What makes the figures stand out and sit on the ground, and how the picture
// brightens as the eye gets used to the dark.

const SUN_GLSL = `vec3(${SUN_DIR.x.toFixed(5)}, ${SUN_DIR.y.toFixed(5)}, ${SUN_DIR.z.toFixed(5)})`;

/**
 * Light catching a figure's edges: amber on the side of the sun, cold from the
 * clouds elsewhere. Added to whatever the material already does.
 */
export function rimLight(m: THREE.Material, strength = 1) {
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `{
        float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        vec3 up = inverseTransformDirection(normal, viewMatrix);
        float sunward = smoothstep(-0.2, 0.9, dot(up, ${SUN_GLSL}));
        vec3 tint = mix(vec3(0.07, 0.095, 0.135) * (0.55 + 0.45 * up.y), vec3(1.0, 0.6, 0.32) * 0.4, sunward);
        outgoingLight += tint * edge * edge * edge * ${strength.toFixed(2)};
      }
      #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => key + 'rim' + strength;
  m.needsUpdate = true;
}

/** A soft dark patch under each figure, so that he stands on the ground and not over it. */
export class FootShadows {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private at = new THREE.Object3D();
  private up = new THREE.Vector3();

  constructor(max: number, dark: number) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      uniforms: { uDark: { value: dark } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uDark; varying vec2 vUv; void main() { float k = max(0.0, 1.0 - dot(vUv, vUv)); gl_FragColor = vec4(0.0, 0.0, 0.0, k * k * uDark); }',
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  begin() {
    this.n = 0;
  }

  add(p: THREE.Vector3, size: number) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.at.position.set(p.x, heightAt(p.x, p.z) + 0.035, p.z);
    this.at.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, normalAt(p.x, p.z, this.up));
    this.at.scale.setScalar(size);
    this.at.updateMatrix();
    this.mesh.setMatrixAt(this.n++, this.at.matrix);
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Banks of mist lying in the low ground, creeping with the wind. */
export function groundMist(count: number) {
  const root = new THREE.Group();
  const map = smokePuff(128);
  const spots: [number, number][] = [
    [-52, -20], [-60, -34], [-44, -30], [-70, -30], [-56, -44], [-30, -32], [-66, -52], [-84, -40], [-14, -36], [-48, -56], [-78, -66], [4, -34],
  ];
  const cards = spots.slice(0, count).map(([x, z], i) => {
    const m = new THREE.SpriteMaterial({ map, color: 0x8d8a88, transparent: true, depthWrite: false, opacity: 0.16, fog: true });
    const s = new THREE.Sprite(m);
    s.scale.set(22 + (i % 3) * 6, 6 + (i % 2) * 2, 1);
    root.add(s);
    return { s, x, z, i };
  });
  return {
    root,
    update(t: number, camera: THREE.Camera) {
      for (const { s, x, z, i } of cards) {
        const px = x + Math.sin(t * 0.05 + i * 1.7) * 5;
        const pz = z + Math.cos(t * 0.04 + i) * 3;
        s.position.set(px, heightAt(px, pz) + 1.6, pz);
        // Not across the eyes: it thins out as he comes near.
        const d = Math.hypot(camera.position.x - px, camera.position.z - pz);
        s.material.opacity = 0.13 * THREE.MathUtils.smoothstep(d, 12, 30);
        s.visible = s.material.opacity > 0.005;
      }
    },
  };
}

/** How bright the picture is: more when he looks away from the sun, taking a second or so to change. */
export class Eye {
  private now = 1.25;
  private dir = new THREE.Vector3();
  update(dt: number, camera: THREE.Camera, renderer: THREE.WebGLRenderer) {
    const to = camera.getWorldDirection(this.dir).dot(SUN_DIR);
    const want = THREE.MathUtils.lerp(1.95, 1.25, THREE.MathUtils.smoothstep(to, -0.3, 0.8));
    this.now += (want - this.now) * (1 - Math.exp(-dt * 1.6));
    renderer.toneMappingExposure = this.now;
  }
}

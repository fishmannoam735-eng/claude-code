import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// The film look: a soft glow on the bright sky, colours pulled towards the
// title art (cold shadows, warm light, low saturation), a vignette and a
// little grain.

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.035 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 0.72);                                  // desaturate
      c *= mix(vec3(0.9, 0.97, 1.08), vec3(1.08, 1.0, 0.9), smoothstep(0.0, 0.5, l)); // split tone
      vec2 d = vUv - 0.5;
      c *= 1.0 - dot(d, d) * 1.15;                                 // vignette
      c += (hash(vUv * 1000.0 + uTime) - 0.5) * uGrain * (0.3 + l); // grain
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }
  `,
};

export interface Post {
  render(time: number): void;
  setSize(w: number, h: number): void;
  setBloom(on: boolean): void;
}

export function buildPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  bloomOn: boolean,
): Post {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const size = renderer.getSize(new THREE.Vector2());
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.6, 0.82);
  bloom.enabled = bloomOn;
  // The glow is soft anyway: work it out at half size, a quarter of the cost.
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w: number, h: number) => bloomSetSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  return {
    render(time) {
      grade.uniforms.uTime.value = time % 100;
      composer.render();
    },
    setSize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    setBloom(on) {
      bloom.enabled = on;
    },
  };
}

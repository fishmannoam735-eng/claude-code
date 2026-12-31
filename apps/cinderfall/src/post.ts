import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// The film look: a soft glow on the bright sky, colours pulled towards the
// title art (cold shadows, warm light, low saturation), a vignette and a
// little grain.

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.03 },
    /** Where the sun is on the screen, and how much of its rays to draw. */
    uSun: { value: new THREE.Vector3(0.5, 0.5, 0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform vec3 uSun;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      #ifdef RAYS
      if (uSun.z > 0.0) {
        // Rays: the bright sky smeared outwards from the sun, over whatever stands before it.
        vec2 to = (uSun.xy - vUv) * 0.62 / float(RAYS);
        vec2 p = vUv + to * hash(vUv * 731.0 + uTime);
        float sum = 0.0;
        for (int i = 0; i < RAYS; i++) {
          p += to;
          vec3 s = texture2D(tDiffuse, p).rgb;
          sum += smoothstep(0.45, 1.1, dot(s, vec3(0.333))) * (1.0 - float(i) / float(RAYS));
        }
        float near = 1.0 - smoothstep(0.1, 0.95, distance(vUv, uSun.xy));
        c += vec3(1.0, 0.66, 0.36) * sum / float(RAYS) * near * uSun.z * 0.2 * (1.0 - 0.6 * l);
      }
      #endif
      c += c * 0.55 * (1.0 - smoothstep(0.0, 0.22, l));            // open up the darkest parts
      c = mix(vec3(l), c, 0.84);                                  // a little less colour
      c *= mix(vec3(0.88, 0.97, 1.12), vec3(1.07, 1.0, 0.91), smoothstep(0.0, 0.45, l)); // cold shadows, warm light
      c = mix(c, c * c * (3.0 - 2.0 * min(c, 1.0)), step(c, vec3(1.0)) * 0.25);            // contrast
      vec2 d = vUv - 0.5;
      c *= 1.0 - dot(d, d) * 0.8;                                  // vignette
      c += (hash(vUv * 1000.0 + uTime) - 0.5) * uGrain * (0.3 + l); // grain
      gl_FragColor = vec4(max(c, 0.0), 1.0);
      // To the screen's own brightness and colours, in the same pass: one fewer for a phone.
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export interface Post {
  /** What the scene is drawn into (shaders are made for it, not for the screen). */
  target: THREE.WebGLRenderTarget;
  render(time: number): void;
  setSize(w: number, h: number): void;
  setBloom(on: boolean): void;
  /** Where the sun is on the screen (0..1), and how strongly it shines into the lens. */
  setSun(x: number, y: number, k: number): void;
}

export function buildPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  bloomOn: boolean,
  rays: number,
  /** The glow is worked out this many times smaller. */
  soft: number,
): Post {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const size = renderer.getSize(new THREE.Vector2());
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / soft, size.y / soft), 0.2, 0.55, 0.9);
  bloom.enabled = bloomOn;
  // The glow is soft anyway: at half size it is a quarter of the cost.
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w: number, h: number) => bloomSetSize(Math.max(1, Math.round(w / soft)), Math.max(1, Math.round(h / soft)));
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  if (rays) grade.material.defines.RAYS = rays;
  composer.addPass(grade);
  return {
    target: composer.renderTarget1,
    render(time) {
      grade.uniforms.uTime.value = time % 100;
      composer.render();
    },
    setSize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    setSun(x, y, k) {
      grade.uniforms.uSun.value.set(x, y, k);
    },
    setBloom(on) {
      bloom.enabled = on;
    },
  };
}

import * as THREE from 'three';

// A heavy overcast sky with a low sun breaking through, as in the title art.
// Drawn by one shader on a dome; the same dome lights the world through an
// environment map, so the colours of sky and ground agree.

export const SUN_DIR = new THREE.Vector3(0.12, 0.075, -1).normalize();

const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w * 0.99999; // always at the far plane
  }
`;

const frag = /* glsl */ `
  uniform vec3 uSun;
  uniform float uTime;
  uniform float uClouds;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  #define OCTAVES 5
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < OCTAVES; i++) { s += vnoise(p) * a; p = p * 2.03 + 1.7; a *= 0.5; }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    float sunDot = max(dot(d, uSun), 0.0);
    float h = d.y;

    // Base gradient: bruised blue-grey above, smoky amber at the horizon near the sun.
    vec3 zenith = vec3(0.018, 0.02, 0.024);
    vec3 horizon = vec3(0.11, 0.1, 0.097);
    vec3 col = mix(horizon, zenith, smoothstep(-0.02, 0.35, h));
    vec3 warm = vec3(1.0, 0.52, 0.26);
    // A band of amber haze along the horizon towards the sun.
    float band = exp(-max(h, 0.0) * 14.0);
    col += warm * pow(sunDot, 3.0) * band * 0.9;
    col += warm * pow(sunDot, 40.0) * 1.2;

    // Clouds on a plane above the world: heavy, dark, lit at the edges near the sun.
    if (uClouds > 0.5 && h > -0.05) {
      vec2 uv = d.xz / (h + 0.1) * 0.7;
      uv += vec2(uTime * 0.006, uTime * 0.002);
      float c = fbm(uv * 1.1);
      float c2 = fbm(uv * 2.7 + 4.0); // detail layer
      float shape = c * 0.85 + c2 * 0.3;
      float dens = smoothstep(0.4, 0.62, shape);
      float thick = smoothstep(0.5, 0.8, shape);
      vec3 cloudDark = vec3(0.022, 0.022, 0.025);
      vec3 cloudMid = vec3(0.075, 0.07, 0.07);
      vec3 cloud = mix(cloudMid, cloudDark, thick);
      // Silver-amber rims where thin cloud faces the sun.
      float rim = (1.0 - thick) * dens;
      cloud += mix(vec3(0.12, 0.11, 0.1), warm * 0.8, pow(sunDot, 5.0)) * rim * (0.35 + pow(sunDot, 2.0));
      float fade = smoothstep(-0.03, 0.1, h);
      col = mix(col, cloud, dens * fade);
      // Light breaking through the gaps near the sun.
      col += warm * pow(sunDot, 10.0) * (1.0 - dens) * band * 0.6;
    }

    // Sun disc, dimmed by haze.
    col += vec3(1.0, 0.8, 0.58) * smoothstep(0.9990, 0.9996, sunDot) * 3.0;

    // Below the horizon: fog colour, so distant ground melts into the sky.
    col = mix(col, horizon * 0.9, smoothstep(0.0, -0.08, h));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function makeSky(clouds: boolean) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uTime: { value: 0 },
      uClouds: { value: clouds ? 1 : 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), mat);
  mesh.frustumCulled = false;
  // Drawn after the ground and buildings, so the depth test throws away every
  // pixel they cover before the (costly) cloud shader runs there.
  mesh.renderOrder = 1000;
  return { mesh, material: mat };
}

/** Environment light from a still copy of the sky. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const { mesh } = makeSky(false);
  mesh.scale.setScalar(0.1);
  scene.add(mesh);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/** The fog matches the sky at the horizon. */
export const FOG_COLOR = new THREE.Color(0.1, 0.094, 0.09);

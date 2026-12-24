import * as THREE from 'three';
import { skyPhoto } from './photos';

// A photographed sky (photos.ts) with a low sun breaking through ash, as in the
// title art, on a dome. The same dome lights the world through an environment
// map, so the colours of sky and ground agree.

export const SUN_DIR = new THREE.Vector3(0.12, 0.075, -1).normalize();

/** The fog matches the sky at the horizon. */
export const FOG_COLOR = new THREE.Color(0.125, 0.114, 0.105);

/** Haze is amber towards the sun, and dim and cold away from it. */
const HAZE = /* glsl */ `
  vec3 hazeColour(vec3 c, float toSun) {
    float s = max(toSun, 0.0);
    return c * mix(vec3(0.5, 0.55, 0.66), vec3(1.0), smoothstep(-0.6, 0.7, toSun)) * mix(vec3(1.0), vec3(3.0, 1.75, 0.95), s * s * s * 0.75);
  }
`;

// Everything's fog takes its colour from that too.
{
  const c = THREE.ShaderChunk as Record<string, string>;
  const { x, y, z } = SUN_DIR;
  c.fog_pars_vertex = c.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\nvarying float vFogSun;\nvarying float vFogThick;');
  c.fog_vertex = c.fog_vertex.replace(
    'vFogDepth = - mvPosition.z;',
    `vFogDepth = length(mvPosition.xyz);\nvFogSun = dot(normalize(mvPosition.xyz), (viewMatrix * vec4(${x.toFixed(5)}, ${y.toFixed(5)}, ${z.toFixed(5)}, 0.0)).xyz);
// It lies thicker in the low ground.
vFogThick = 1.0 + 1.3 * smoothstep(3.0, -12.0, cameraPosition.y + dot(mvPosition.xyz, viewMatrix[1].xyz));`,
  );
  c.fog_pars_fragment = c.fog_pars_fragment.replace('varying float vFogDepth;', `varying float vFogDepth;\nvarying float vFogSun;\nvarying float vFogThick;\n${HAZE}`);
  c.fog_fragment = c.fog_fragment.replaceAll('* fogDensity', '* fogDensity * vFogThick').replace('- fogDensity', '- fogDensity * vFogThick').replace('gl_FragColor.rgb, fogColor, fogFactor', 'gl_FragColor.rgb, hazeColour(fogColor, vFogSun), fogFactor');
}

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
  uniform sampler2D uPhoto;
  uniform vec3 uSun;
  uniform vec3 uHaze;
  uniform float uTime;
  uniform float uDisc;
  varying vec3 vDir;
  ${HAZE}
  // The photograph covers the sky from straight up to a little below the
  // horizon, with its sun in the middle; brightness is stored as a root.
  vec3 photo(vec3 d, float turn) {
    float u = atan(d.x * -uSun.z + d.z * uSun.x, d.x * uSun.x + d.z * uSun.z) / 6.2831853 + 0.5 + turn;
    float v = 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265 / 0.53;
    // (No mipmaps, so the join of u from 1 to 0 does not show.)
    vec3 c = texture2D(uPhoto, vec2(u, clamp(v, 0.001, 0.999))).rgb;
    return c * c * 6.0;
  }

  void main() {
    vec3 d = normalize(vDir);
    float sunDot = max(dot(d, normalize(uSun)), 0.0);
    // The clouds creep, the light behind them stays.
    vec3 col = photo(d, sin(uTime * 0.004) * 0.012);
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // The glare held back, so that the clouds in it still show.
    col /= 1.0 + l * 1.1;
    l /= 1.0 + l * 1.1;
    // Ash in the air: less colour, darker overhead, amber towards the sun.
    col = mix(vec3(l), col, 0.45) * vec3(1.03, 1.0, 0.95);
    col *= mix(1.5, 0.75, smoothstep(0.1, 0.9, d.y));
    vec3 warm = vec3(1.0, 0.5, 0.2);
    float band = exp(-max(d.y, 0.0) * 9.0);
    col *= mix(vec3(1.0), warm * 1.5, pow(sunDot, 3.0) * band * 0.75);
    col += warm * (pow(sunDot, 6.0) * band * 0.08 + pow(sunDot, 80.0) * 0.35);
    col += vec3(1.0, 0.76, 0.5) * smoothstep(0.9990, 0.9996, sunDot) * 2.5 * uDisc;
    // Haze at the horizon, so distant ground melts into the sky.
    vec3 haze = hazeColour(uHaze, dot(d, normalize(uSun)));
    col = mix(col, haze, 1.0 - smoothstep(-0.015, 0.11, d.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function makeSky(disc = true) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uPhoto: { value: skyPhoto },
      uSun: { value: SUN_DIR.clone() },
      uHaze: { value: FOG_COLOR },
      uTime: { value: 0 },
      uDisc: { value: disc ? 1 : 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), mat);
  mesh.frustumCulled = false;
  // Drawn after the ground and buildings, so nothing is spent on what they hide.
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

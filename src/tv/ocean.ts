import * as THREE from 'three';

// Wave function: shared by the shader and JS (so the penguin sits exactly on the water).
// Sum of a few directional sine waves. No horizontal displacement, so the height is cheap to compute.
export const WAVES: { dir: [number, number]; amp: number; len: number; speed: number }[] = [
  { dir: [0.0, 1.0], amp: 0.55, len: 18, speed: 1.0 },
  { dir: [0.6, 0.8], amp: 0.28, len: 9, speed: 1.3 },
  { dir: [-0.7, 0.7], amp: 0.18, len: 6, speed: 1.6 },
  { dir: [0.95, -0.3], amp: 0.08, len: 3.2, speed: 2.1 },
];

const K = WAVES.map((w) => (2 * Math.PI) / w.len);
const DIRS = WAVES.map((w) => { const l = Math.hypot(w.dir[0], w.dir[1]); return [w.dir[0] / l, w.dir[1] / l]; });

export function waveHeight(x: number, z: number, t: number): number {
  let h = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    h += w.amp * Math.sin(K[i] * (DIRS[i][0] * x + DIRS[i][1] * z) + t * w.speed * 2);
  }
  return h;
}

/** Surface normal (analytical derivative) */
export function waveNormal(x: number, z: number, t: number, out = new THREE.Vector3()): THREE.Vector3 {
  let dx = 0, dz = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    const c = w.amp * K[i] * Math.cos(K[i] * (DIRS[i][0] * x + DIRS[i][1] * z) + t * w.speed * 2);
    dx += c * DIRS[i][0];
    dz += c * DIRS[i][1];
  }
  return out.set(-dx, 1, -dz).normalize();
}

const glslWaves = WAVES.map((w, i) =>
  `h += ${w.amp.toFixed(3)} * sin(${K[i].toFixed(5)} * dot(vec2(${DIRS[i][0].toFixed(5)}, ${DIRS[i][1].toFixed(5)}), p) + t * ${(w.speed * 2).toFixed(3)});`,
).join('\n    ');

export function createOcean(size = 140, segments = 70) {
  const geo = new THREE.PlaneGeometry(size, size * 1.6, segments, Math.round(segments * 1.6));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -size * 0.45); // more water ahead of the camera than behind

  const uniforms = {
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color('#0a5f8f') },
    uShallow: { value: new THREE.Color('#2bc4d8') },
    uFoam: { value: new THREE.Color('#f4ffff') },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, -0.45).normalize() },
    uFogColor: { value: new THREE.Color('#bfe9ff') },
    uFogNear: { value: 40 },
    uFogFar: { value: 110 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying float vH;
      float waveH(vec2 p, float t) {
        float h = 0.0;
        ${glslWaves}
        return h;
      }
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float h = waveH(wp.xz, uTime);
        wp.y += h;
        vWorld = wp.xyz;
        vH = h;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uDeep, uShallow, uFoam, uSunDir, uFogColor;
      uniform float uFogNear, uFogFar;
      varying vec3 vWorld;
      varying float vH;
      void main() {
        // flat normal per triangle: low-poly look, without extra attributes
        vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        if (n.y < 0.0) n = -n;
        float diff = clamp(dot(n, uSunDir), 0.0, 1.0);
        float hN = clamp(vH * 0.9 + 0.5, 0.0, 1.0);
        vec3 col = mix(uDeep, uShallow, hN);
        col *= 0.6 + 0.55 * diff;
        // foam on the crests
        float foam = smoothstep(0.62, 0.85, vH);
        col = mix(col, uFoam, foam * 0.85);
        // sun glint
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float spec = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 40.0);
        col += spec * 0.5;
        float d = length(cameraPosition - vWorld);
        float fog = smoothstep(uFogNear, uFogFar, d);
        gl_FragColor = vec4(mix(col, uFogColor, fog), 1.0);
      }`,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    uniforms,
    /** Ocean follows the player in grid steps (no "swimming" of the vertices) */
    follow(x: number, z: number) {
      const step = size / segments;
      mesh.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step);
    },
  };
}

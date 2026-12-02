import * as THREE from 'three';

let gradient: THREE.DataTexture | null = null;

/** 3-step toon gradient: cel shading on cheap hardware */
function toonGradient() {
  if (gradient) return gradient;
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}

const cache = new Map<string, THREE.MeshToonMaterial>();
export function toon(color: THREE.ColorRepresentation): THREE.MeshToonMaterial {
  const key = new THREE.Color(color).getHexString();
  let m = cache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() });
    cache.set(key, m);
  }
  return m;
}

let vc: THREE.MeshToonMaterial | null = null;
/** Shared toon material for baked meshes (color comes from the vertex colors) */
export function toonVertexColors(): THREE.MeshToonMaterial {
  if (!vc) vc = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  return vc;
}
